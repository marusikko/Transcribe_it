/*! Voice Dust
MIT License

Copyright (c) 2026 Voice Dust contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
(() => {
  if (customElements.get('voice-dust')) return;

  const clamp = n => Math.max(0, Math.min(1, n));
  const bell = x => Math.exp(-x*x);
  const glyphs = ' .,:;+il1xvszawkoe3Z8B#MW@';
  // Spatially stable seeds keep the lattice still while individual cells breathe.
  function noise(i) {
    const n = Math.sin(i * 123.4567 + 18.72) * 43758.5453;
    return n - Math.floor(n);
  }

  class VoiceDust extends HTMLElement {
    static observedAttributes = ['variant','accent-color','theme','base-color'];
    constructor() {
      super();
      this.attachShadow({mode:'open'}).innerHTML = `
        <style>
          :host { display:block; position:relative; container-type:inline-size;
            isolation:isolate; font-family:var(--dust-font,"Roboto Mono",monospace);
            color:var(--dust-ink,#fafafa); }
          :host([theme="light"]) {
            --dust-surface:#e5e6e9; --dust-control:#ccced3; --dust-ink:#35373c;
          }
          :host([theme="light"]) .trace {
            filter:drop-shadow(0 1px 1px #3b405070) drop-shadow(0 0 3px #3b40504d);
          }
          :host([theme="light"]) .lamp { box-shadow:0 0 0 1px #34374633,0 1px 3px #34374655 }
          :host([theme="light"][accent-color="#606269"]) .trace { filter:none }
          .panel { background:var(--dust-surface,#212121); border-radius:5cqw;
            height:max(31cqw,136px); overflow:hidden; position:relative;
            box-shadow:inset 0 1px 1px #ffffff0b,inset 0 0 0 1px #ffffff05; }
          .row { display:flex; align-items:center; position:absolute; inset:0 4.3% auto;
            height:max(12cqw,52px); gap:3cqw; }
          .line { min-width:0; flex:1; position:relative; font-size:max(3.02cqw,15px);
            letter-spacing:-.045em; line-height:1.4; height:1.4em; }
          .viewport { overflow:hidden; height:2.8em; max-width:76cqw }
          .text { white-space:pre; line-height:1.4em }
          .text span { display:block; overflow:hidden; height:1.4em }
          .time { font-size:max(2.18cqw,12px); opacity:.64; font-variant-numeric:tabular-nums; }
          .lamp { display:inline-block; width:.43em; height:.43em; border-radius:50%;
            background:currentColor; margin-right:.5em; vertical-align:.16em; }
          canvas { position:absolute; width:100%; pointer-events:none; }
          .trace { height:100%; bottom:0; left:0; }
          button { position:absolute; right:3.2%; bottom:14%; border-radius:50%;
            width:max(44px,9.8cqw); aspect-ratio:1; border:0; padding:0;
            color:inherit; background:var(--dust-control,#343434);
            cursor:pointer; display:grid; place-items:center; }
          button:hover { filter:brightness(1.22) }
          button:focus-visible { outline:2px solid currentColor; outline-offset:3px }
          button:before { content:""; width:21%; aspect-ratio:1; border-radius:20%; background:currentColor }
          button.play:before { border-radius:0; width:24%; transform:translateX(10%);
            clip-path:polygon(0 0,100% 50%,0 100%) }
          button[hidden] { display:none }
          :host {height:100%}
          .panel {position:absolute;inset:auto 0 0;height:auto;max-height:100%;box-sizing:border-box;
            display:flex;flex-direction:column;padding:17px 5% 110px}
          .row {display:contents}
          .line {font-size:18px;line-height:1.55;letter-spacing:-.02em;height:auto;flex:0 1 auto;
            min-height:0;overflow-y:auto;scrollbar-width:none;overflow-anchor:none}
          .viewport {max-width:none;height:auto}
          .text,.settled {line-height:inherit}
          .settled {white-space:normal;overflow-wrap:anywhere}
          .text span {height:1.55em}
          .text {overflow:hidden;transition:height .25s ease-out}
          .row>div:last-child {position:absolute;bottom:15px;right:5%;opacity:.8}
          .trace {height:152px}
          :host([headline]) .panel{inset:0;padding:0;box-shadow:none;background:none;border-radius:0}
          :host([headline]) .trace{inset:0;height:100%;width:100%;filter:none}
          :host([headline]) .row{display:none}
          @media(prefers-reduced-motion:reduce){.text{transition:none}}
        </style>
        <div class="panel">
          <canvas class="trace" aria-hidden="true"></canvas>
          <div class="row">
            <div class="line"><div class="viewport"><div class="settled"></div><div class="text"></div></div></div>
            <div><i class="lamp"></i><span class="time">0:00</span></div>
          </div>
          <button type="button" hidden></button>
        </div>`;
      const get = selector => this.shadowRoot.querySelector(selector);
      this.trace = get('.trace');
      this.label = get('.text');
      this.past = get('.settled');
      this.scroll = get('.line');
      this.time = get('.time');
      this.button = get('button');
      this.button.onclick = () => this.dispatchEvent(new CustomEvent('dust-toggle',{bubbles:true}));
      this.resize = new ResizeObserver(() => this.measure());
      this.motion = matchMedia('(prefers-reduced-motion: reduce)');
      this.refresh = () => this.render(this.state);
      this.state = {text:'', seconds:0, level:0, progress:1};
    }

    resetText() {
      this.past.replaceChildren();
      this.label.style.height='';
      this.layoutData=null;
      this.state.text='';
    }
    settle() {
      // Preserve the actual rendered lines in place, inside the growing panel.
      const phrase=document.createElement('div');
      phrase.textContent=this.phrase;
      this.past.append(phrase);
      this.label.replaceChildren();
      this.label.style.transition='none';
      this.label.style.height='0px';
      this.label.offsetHeight;
      this.label.style.transition='';
      this.layoutData=null;
      this.state.text='';
    }
    connectedCallback() {
      this.resize.observe(this);
      this.motion.addEventListener('change',this.refresh);
      this.measure();
      document.fonts.ready.then(()=>{ if (this.isConnected) this.measure(); });
    }
    disconnectedCallback() {
      this.resize.disconnect();
      this.motion.removeEventListener('change',this.refresh);
    }
    attributeChangedCallback(name) {
      if (!this.isConnected) return;
      if (name==='accent-color' || name==='base-color') this.updateColor();
      this.refresh();
    }

    measure() {
      const scale = Math.min(devicePixelRatio || 1, 2);
      const panelBox = this.trace.getBoundingClientRect();
      this.trace.width = Math.round(panelBox.width*scale);
      this.trace.height = Math.round(panelBox.height*scale);
      this.trace.getContext('2d').scale(scale,scale);
      this.trace.w = panelBox.width;
      this.trace.h = panelBox.height;
      const lineBox = this.label.parentElement.parentElement.getBoundingClientRect();
      this.lineX = lineBox.left-panelBox.left;
      this.lineY = lineBox.top-panelBox.top+lineBox.height*.5;
      this.updateColor();
      this.layoutData = null;
      this.refresh();
    }

    updateColor() {
      const color = this.getAttribute('accent-color');
      this.ink = color && CSS.supports('color',color) ? color : '#fafafa';
      const base = this.getAttribute('base-color');
      this.waveInk = this.ink;
      if (base && CSS.supports('color',base) && this.trace.h) {
        // Keep the lower band warm while the crest and airborne particles cool.
        const h = this.trace.h;
        const wash = this.trace.getContext('2d').createLinearGradient(0,h*.59,0,h);
        wash.addColorStop(0,this.ink);
        wash.addColorStop(.48,this.ink);
        wash.addColorStop(.86,base);
        wash.addColorStop(1,base);
        this.waveInk = wash;
      }
      this.shadowRoot.querySelector('.lamp').style.color=this.ink;
      // Cache one soft halo instead of running a blur filter for every light.
      this.halo ??= document.createElement('canvas');
      this.halo.width = this.halo.height = 64;
      const ctx = this.halo.getContext('2d');
      const glow = ctx.createRadialGradient(32,32,0,32,32,32);
      glow.addColorStop(0,'rgba(255,255,255,.82)');
      glow.addColorStop(.21,'rgba(255,255,255,.36)');
      glow.addColorStop(.52,'rgba(255,255,255,.09)');
      glow.addColorStop(1,'rgba(255,255,255,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0,0,64,64);
      ctx.globalCompositeOperation = 'source-in';
      ctx.fillStyle = this.ink;
      ctx.fillRect(0,0,64,64);
    }

    // Host owns the clock, media and controls. Sending the same state redraws the same frame.
    render(frame) {
      if(this.hasAttribute('headline'))return;
      this.state = {...this.state,...frame};
      if (!this.isConnected || !this.trace.w) return;
      const {text,seconds,level,progress,action,playing} = this.state;
      const sec = Math.max(0,Math.floor(seconds));
      const stamp = Math.floor(sec/60) + ':' + String(sec%60).padStart(2,'0');
      if (this.time.textContent !== stamp) this.time.textContent = stamp;
      if (this.action !== action || this.playing !== playing) {
        this.action = action;
        this.playing = playing;
        this.button.hidden = !action;
        this.button.setAttribute('aria-label',action || '');
        this.button.classList.toggle('play',!playing);
        this.shadowRoot.querySelector('.lamp').style.opacity = playing === false ? .25 : 1;
      }
      const reduced = this.motion.matches;
      const t = reduced ? 0 : seconds;
      this.accent = reduced ? 0 : clamp(this.state.accent ?? (level-.44)*1.8)*clamp(level*3);
      this.caption(t, reduced ? 1 : clamp(progress));
      this.wave(t, reduced ? Math.round(clamp(level)*4)/4 : clamp(level), reduced);
    }

    // Measure only when the phrase, font size or container changes. Sample
    // real ink pixels once so that loose sparks settle on letter strokes.
    layout(text) {
      const style = getComputedStyle(this.label);
      const step = parseFloat(style.lineHeight);
      const width = this.label.getBoundingClientRect().width;
      const sheet = document.createElement('canvas');
      sheet.width = Math.max(1,Math.ceil(width));
      sheet.height = Math.ceil(step);
      const ink = sheet.getContext('2d',{willReadFrequently:true});
      ink.font = style.fontWeight+' '+style.fontSize+' '+style.fontFamily;
      ink.letterSpacing = style.letterSpacing;
      ink.textBaseline = 'middle';
      const measure = str => ink.measureText(str).width;
      const lines = [];
      let line = '', total = 0;
      const commit = () => {
        const node = document.createElement('span');
        node.textContent = line;
        const size = measure(line);
        ink.clearRect(0,0,sheet.width,step);
        ink.fillText(line,0,step*.53);
        const pixels = ink.getImageData(0,0,sheet.width,sheet.height).data;
        const dots = [];
        for (let x=0;x<sheet.width;x+=2) {
          for (let y=0;y<step;y+=2) {
            if (pixels[4*(y*sheet.width+x)+3]>90) dots.push([x,y-step/2]);
          }
        }
        lines.push({node,start:total,size,dots});
        total += size;
        line = '';
      };
      const segmenter = typeof Intl.Segmenter === 'function' ?
        new Intl.Segmenter(undefined,{granularity:'grapheme'}) : null;
      for (const word of text.match(/\S+\s*|\s+/gu) || []) {
        if (line && measure(line+word.trimEnd())>width-1) commit();
        if (measure(word.trimEnd())<=width-1) { line+=word; continue }
        const parts = segmenter ? Array.from(segmenter.segment(word),p=>p.segment) : Array.from(word);
        for (const part of parts) {
          if (line && measure(line+part)>width-1) commit();
          line+=part;
        }
      }
      if (line || !lines.length) commit();
      this.label.replaceChildren(...lines.map(line=>line.node));
      this.layoutData = {lines,total,step,width};
    }

    caption(t,p) {
      const {text,waiting=false,rate=0} = this.state;
      if (!this.layoutData || text!==this.phrase) {
        this.layout(text);
        this.phrase = text;
      }
      const {lines,total,step,width} = this.layoutData;
      const tiles = this.getAttribute('variant')==='tiles';
      this.cursor = total*p;
      this.speed = this.motion.matches ? 0 : total*clamp(rate);
      let current = lines.findIndex(l=>l.start+l.size>this.cursor);
      if (current<0) current=lines.length-1;
      this.first = Math.max(0,current-1);
      this.label.style.opacity = waiting ? '.43' : '1';
      const height=(text?(current+1)*step:0)+'px';
      if(this.label.style.height!==height)this.label.style.height=height;
      this.scroll.scrollTop=this.scroll.scrollHeight;
      const rect=this.label.getBoundingClientRect();
      this.lineY=rect.top-this.trace.getBoundingClientRect().top+(this.first+.5)*step;
      const c = this.trace.getContext('2d');
      c.clearRect(0,0,this.trace.w,this.trace.h);
      c.fillStyle = this.ink;
      for (let i=0;i<lines.length;i++) {
        const {node,start,size,dots} = lines[i];
        const edge = this.cursor-start;
        const tail = Math.min(step*2.25,total*.22);
        const feather = Math.min(tail,(total-this.cursor)*2);
        const end = edge;
        const complete = p>=1 || edge>=size+feather;
        node.style.maskImage = complete ? '' : 'linear-gradient(90deg,black '+(end-feather)+'px,transparent '+end+'px)';
        if (i<this.first || i>this.first+1 || edge<=0 || complete) continue;
        const cy = this.lineY+(i-this.first)*step;
        for (let j=0;j<dots.length;j++) {
          const [x,y] = dots[j];
          const a = (edge-x)/tail;
          if (a<0 || a>1 || noise(j+19)<.65) continue;
          const wobble = (1-a)*step*.23;
          const px = this.lineX+x+wobble*Math.cos(t*8+j);
          const py = cy+y+wobble*Math.sin(t*9+j*2);
          c.globalAlpha = clamp((1-a)*1.7)*clamp(feather/step)*(.37+.63*noise(j+91));
          this.glint(c,px,py,step*.22,.6);
          const r = step*(.022+.024*noise(j));
          if (tiles) this.tile(c,px,py,2*r);
          else { c.beginPath(); c.arc(px,py,r,0,Math.PI*2); c.fill(); }
        }
      }
      c.globalAlpha=1;
      this.current = current;
    }

    glint(c,x,y,r,alpha) {
      const a = c.globalAlpha;
      c.globalAlpha = clamp(a*alpha);
      c.drawImage(this.halo,x-r,y-r,2*r,2*r);
      c.globalAlpha = a;
    }

    // Rounded corners and a diffuse halo keep the tiles soft at small sizes.
    tile(c,x,y,size) {
      c.beginPath();
      c.roundRect(x-size/2,y-size/2,size,size,size*.29);
      c.fill();
    }

    // A fixed grid carries the voice. Only small sparks leave its crest.
    // The title uses the transcription wave, with its crest facing down.
    headline(t,rows,progress,level) {
      const {w,h}=this.trace;
      if(!w||!h)return;
      const c=this.trace.getContext('2d');
      c.clearRect(0,0,w,h);
      if(!level||this.motion.matches)return;
      const step=rows[0].height;
      const lines=[{size:rows[0].width,start:0},{size:rows[1].width,start:rows[0].width}];
      const total=lines[0].size+lines[1].size;
      this.layoutData={lines,step,total,width:w};
      this.first=this.current=0;
      this.lineX=rows[0].left;
      this.lineY=h-rows[0].top-step/2;
      this.cursor=progress*total;
      this.speed=total/1.35;
      this.accent=level;
      this.state.pull=clamp((1-progress)*5);
      this.state.flightTime=t;
      c.save();
      this.wave(t,level,false);
      c.restore();
    }

    // All three styles share the voice envelope and landing times.
    wave(t,level,still) {
      const {w,h} = this.trace, c = this.trace.getContext('2d');
      const variant = this.getAttribute('variant');
      const ascii = variant === 'ascii', tiles = variant === 'tiles';
      const pitch = tiles ? Math.max(5.6,w/72) : Math.max(ascii ? 5 : 4.2,w/(ascii ? 94 : 88));
      const dy = ascii ? pitch*1.72 : pitch;
      const headline=this.hasAttribute('headline');
      const cols = Math.max(1,Math.floor(w*(headline?.5:.415)/pitch));
      const pull = still || this.state.waiting ? 0 : clamp(this.state.pull ?? 1)*clamp(level*3);
      const beat = this.accent;
      if (level<.01) t=0;
      const drift = .043*Math.sin(4.1*t)+.027*Math.sin(7.4*t+.6);
      const center = w*(.5+drift);
      const distance = h-this.lineY;
      const second = this.current>0;
      const amplitude = Math.min(distance*(second ? .51 : .64),distance-(second ? 1.65 : .66)*this.layoutData.step);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = this.waveInk;
      c.font = '500 '+pitch*1.62+'px "Roboto Mono", monospace';
      const tick = Math.floor(t*11);
      const profile = u => {
        const width = .244+.065*Math.sin(5.8*t)+.048*(1-level);
        const main = .74*bell(u/width);
        const side = .18*bell((u-.27)/.29)+.16*bell((u+.31)/.29);
        return (main+side)*(.99+.044*Math.sin(21*u-7*t)+.045*Math.sin(28*u+5*t));
      };
      const tops = tiles ? [] : null;
      for (let i=-cols;i<=cols;i++) {
        const x = i/cols;
        const px = w/2+i*pitch;
        const u = (px-center)/(.415*w);
        const fade = clamp((1-Math.abs(x))*5);
        const height = (.98+profile(u)*level*amplitude/dy)*fade;
        if (tiles) {
          // Stagger columns, then lock each new block to the grid.
          const stack = height + (noise(i*37)-.5)*level*1.55*fade;
          const rows = Math.round(stack);
          const top = h-pitch*(rows-.32);
          if (rows && Math.abs(px-center)<pitch*4.6) tops.push([px,top]);
          for (let j=0;j<rows;j++) {
            const cap = j===rows-1;
            const y = h-pitch*(j+.68);
            const flash = bell((rows-j-1-(t*10)%8)/1.25);
            const seed = noise(i*79+j*11);
            const shimmer = .5+.5*Math.sin(t*10+seed*19+j*.8);
            const light = clamp(.38*seed+.40*shimmer+.22*flash+.11*beat);
            const hot = cap ? .85+.15*shimmer : clamp((light-.49)*3.9);
            const size = pitch*(.47+.16*light+.16*hot);
            c.globalAlpha = clamp((.3+.7*hot+.22*light)*(.12+.88*clamp(level*3))*fade);
            if (!still) this.glint(c,px,y,pitch*(1.09+.59*hot),.26+.46*hot);
            this.tile(c,px,y,size);
          }
          continue;
        }
        for (let j=0;j<height+.3;j++) {
          const id = i*137+j*17;
          const pulse = .5+.5*Math.sin(t*10+noise(id)*20);
          const band = .5+.5*Math.sin(j*1.33+Math.abs(u)*7-t*17);
          const light = .36*pulse+.44*noise(id+119)+.2*band;
          const sparkle = clamp((light+.075*beat+.065*band-.56)*7);
          const strength = clamp(height-j-.12)*clamp(1.27-Math.abs(x))*(.14+.86*Math.sqrt(level));
          if (strength<.01) continue;
          const depth=dy*(j+(headline?.48:.74))+dy*.1*band*beat;
          const py=headline?depth:h-depth;
          if (ascii) {
            // Keep the type lit. Only the silhouette and silence fade the ink.
            // Let the halo carry the beat without blinking out individual letters.
            const coverage = clamp((height-j-.12)*7)*clamp((1-Math.abs(x))*12);
            c.globalAlpha = coverage*(.16+.84*clamp(level*6))*(.94+.06*light);
            if(headline)c.globalAlpha*=.32+.68*clamp(1-py/(amplitude+.01));
            if (!still) this.glint(c,px,py,pitch*(1.24+.5*sparkle),.24+.43*sparkle+.13*beat);
            const density = clamp(.06+strength*.53+light*.2+.30*noise(id+Math.floor((tick+noise(id)*5)/3)));
            const glyph = glyphs[Math.floor(density*(glyphs.length-1))];
            c.fillText(glyph,px,py);
            if (c.globalAlpha>.8) c.fillText(glyph,px,py);
          } else {
            c.globalAlpha = clamp(strength*(.34+light*light*1.7+.75*sparkle))*clamp(1.72-1.13*Math.abs(x));
            if (!still && sparkle>.08) this.glint(c,px,py,pitch*(1.14+.57*sparkle),sparkle*(.76+.22*beat));
            const radius = pitch*(.085+strength*(.062*light+.26*sparkle+.035*beat));
            c.beginPath(); c.arc(px,py,radius,0,2*Math.PI); c.fill();
          }
        }
      }
      c.fillStyle = this.ink;
      if (pull>0 && this.layoutData.total>0) this.lift(c,t,pull,center,h-level*amplitude*profile(0),pitch,tops);
    }

    lift(c,t,pull,center,crest,pitch,tops) {
      const {lines,total,step,width} = this.layoutData;
      const w = this.trace.w;
      const lead = this.speed;
      const since = this.state.flightTime ?? t;
      const period = .235, duration = .40;
      const index = Math.floor(since/period);
      // Predict each packet's landing from its remaining time. A packet
      // can already turn toward the next row as the previous one resolves.
      for (let k=index-2;k<=index;k++) {
        if (k<0) continue;
        const delay = k*period+.046*noise(k*29);
        const count = tops ? Math.min(tops.length, 4+k%3) : Math.round((18+22*noise(k+7))*Math.min(1,w/470));
        for (let i=0;i<count;i++) {
          const id = k*221+i;
          const life = duration*(.76+.43*noise(id+21));
          const age = (since-delay-.118*noise(id+38))/life;
          if (age<0 || age>=1) continue;
          const aim = this.cursor+lead*life*(1-age)-step*noise(id+71)*.87;
          const pos = Math.min(total,Math.max(0,aim));
          let row = lines.findIndex(line=>line.start+line.size>pos);
          if (row<0) row=lines.length-1;
          if (row<this.first || row>this.first+1) continue;
          const x1 = this.lineX+Math.min(pos-lines[row].start,width-step*.12);
          const downward=this.hasAttribute('headline');
          const y1 = this.lineY+(downward?-step:step)*(row-this.first);
          const source = tops && tops[Math.floor((i+.5)*tops.length/count)];
          const x0 = source ? source[0] : center+w*(.09*(noise(k+15)-.5)+.15*(noise(id+12)-.5));
          const y0 = source ? source[1] : Math.max(y1+step*.64,crest+pitch*(noise(id+32)*2-.45));
          const lift = step*(.68+.72*noise(id+18));
          const spread = step*(noise(id+44)-.5);
          const point = u => {
            const v=1-u;
            const x=x0+(x1-x0)*u*(.54+.46*u)+spread*3*u*v;
            const y=y0*v*v*v+3*v*v*u*(y0-lift)+3*v*u*u*(y1-lift*.35)+y1*u*u*u;
            return [x,(downward?this.trace.h-y:y)+spread*.33];
          };
          const [x,y] = point(age);
          const light = noise(id+127);
          c.globalAlpha = clamp(age*6)*clamp((1-age)*9)*pull*(.55+.45*light);
          if (source) {
            // Shed one tile at a time. Rotate a quarter turn and shrink into the type.
            const turn = age*age*(3-2*age);
            const size = pitch*(.77-.57*turn);
            c.save();
            c.translate(x,y);
            c.rotate((i%2 ? 1 : -1)*turn*Math.PI/2);
            this.glint(c,0,0,size*2.2,.64);
            this.tile(c,0,0,size);
            c.restore();
            continue;
          }
          const r = pitch*(.112+.092*light);
          const [tx,ty] = point(Math.max(0,age-.039));
          const trail = c.createLinearGradient(tx,ty,x,y);
          trail.addColorStop(0,'transparent');
          trail.addColorStop(1,this.ink);
          c.strokeStyle = trail;
          c.lineWidth = r*.84;
          c.beginPath(); c.moveTo(tx,ty); c.lineTo(x,y); c.stroke();
          this.glint(c,x,y,r*4.8,.66);
          c.beginPath(); c.arc(x,y,r,0,Math.PI*2); c.fill();
        }
      }
    }
  }
  customElements.define('voice-dust', VoiceDust);
})();

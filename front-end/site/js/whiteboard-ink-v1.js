/* Lysna board ink. Content is built from lesson blocks, never rendered as model HTML. */
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  function html(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }
  function shape(tag, attrs, parent) {
    var node = document.createElementNS(NS, tag);
    Object.keys(attrs).forEach(function (key) { node.setAttribute(key, attrs[key]); });
    if (parent) parent.appendChild(node);
    return node;
  }
  function canvas(w, h, parent) {
    return shape('svg', { viewBox: '0 0 ' + w + ' ' + h, 'aria-hidden': 'true', focusable: 'false', direction: 'ltr' }, parent);
  }
  function beat(el, mode, weight) {
    el.dataset.ink = mode;
    el.dataset.inkWeight = weight || 1;
    return el;
  }
  function path(parent, d, color, weight, width) {
    return beat(shape('path', { d: d, class: 'ink-stroke' + (color ? ' ink-' + color : ''), pathLength: '1', 'stroke-width': width || 2.4 }, parent), 'stroke', weight);
  }
  function wash(parent, d, color, weight) {
    return beat(shape('path', { d: d, class: 'ink-wash ink-' + color }, parent), 'fill', weight);
  }
  function point(parent, x, y, color) {
    wash(parent, 'M' + (x-5) + ' ' + (y-2) + ' q2 -6 8 -4 q6 4 3 9 q-5 5 -10 1 Z', color, .32);
    path(parent, 'M' + (x-5) + ' ' + (y-2) + ' q2 -6 8 -4 q6 4 3 9 q-5 5 -10 1 Z', color, .6, 1.8);
  }
  function label(parent, x, y, text, color, size) {
    if (!text) return;
    var ar = /[\u0600-\u06ff]/.test(text);
    var node = shape('text', { x: x, y: y, 'text-anchor': 'middle', direction: ar ? 'rtl' : 'ltr', class: 'ink-label' + (color ? ' ink-' + color : '') + (ar ? ' ink-label-ar' : ''), 'font-size': size || 21 }, parent);
    node.textContent = text;
    beat(node, 'fill', .6);
  }
  function connector() {
    var svg = canvas(34, 34);
    svg.classList.add('ink-connector');
    path(svg, 'M14 3 Q8 10 17 17 Q23 23 20 30 M15 25 L20 30 L25 24', 'plum', .6, 2.15);
    return svg;
  }
  function roughRect(x, y, w, h) {
    var r = Math.min(10, h/4);
    return 'M' + (x+r) + ' ' + (y+1) + ' Q' + (x+w*.5) + ' ' + (y-1.3) + ' ' + (x+w-r) + ' ' + y
      + ' Q' + (x+w+1) + ' ' + y + ' ' + (x+w) + ' ' + (y+r+1)
      + ' Q' + (x+w-1.7) + ' ' + (y+h*.55) + ' ' + (x+w) + ' ' + (y+h-r)
      + ' Q' + (x+w+.4) + ' ' + (y+h) + ' ' + (x+w-r) + ' ' + (y+h)
      + ' Q' + (x+w*.5) + ' ' + (y+h+1.5) + ' ' + (x+r) + ' ' + (y+h-1)
      + ' Q' + x + ' ' + (y+h+.5) + ' ' + x + ' ' + (y+h-r)
      + ' Q' + (x+1.1) + ' ' + (y+h*.52) + ' ' + x + ' ' + (y+r)
      + ' Q' + (x-.6) + ' ' + y + ' ' + (x+r) + ' ' + (y+1) + ' Z';
  }
  function renderDiagram(diagram, clean, ar, words) {
    if (!diagram || typeof diagram !== 'object') return null;
    var kind = diagram.kind;
    var labels = Array.isArray(diagram.labels) ? diagram.labels.slice(0, 15).map(clean) : [];
    var values = Array.isArray(diagram.values) ? diagram.values.slice(0, kind==='graph' ? 60 : 12) : [];
    var title = clean(diagram.title);
    var figure = html('figure', 'ink-diagram ink-diagram-' + (['flow','route','clock','triangle','atom','number_line','cell','pie_chart','graph','bar','bar_chart','line','line_chart','plot'].indexOf(kind) >= 0 ? kind : 'chart'));
    if (title) figure.appendChild(beat(html('figcaption', 'ink-heading', title), 'write', 1.2));
    var svg;
    if (kind === 'route') {
      var n = Math.min(5, labels.length);
      if (n < 2) return title ? figure : null;
      svg = canvas(360, 120, figure);
      var dir = ar ? -1 : 1;
      function routeX(i) { return ar ? 318 - i * 276 / (n-1) : 42 + i * 276 / (n-1); }
      for (var i = 0; i < n; i++) {
        var x = routeX(i), next = routeX(i+1), y = 62 + (i % 2 ? -5 : 5), ny = 62 + (i % 2 ? 5 : -5);
        point(svg, x, y, i === n-1 ? 'green' : i === 0 ? 'blue' : 'plum');
        label(svg, x, 100, labels[i], '', n > 3 ? 17 : 20);
        if (i < n-1) {
          var middle = (x + next) / 2;
          path(svg, 'M' + (x+7*dir) + ' ' + y + ' C' + middle + ' ' + (y+17) + ' ' + middle + ' ' + (ny-25) + ' ' + (next-8*dir) + ' ' + ny, 'blue', 2.5, 3.2);
          path(svg, 'M' + (next-16*dir) + ' ' + (ny-8) + ' L' + (next-8*dir) + ' ' + ny + ' L' + (next-18*dir) + ' ' + (ny+4), 'blue', .65);
          label(svg, middle, 37, clean(values[i]), 'blue');
        }
      }
    } else if (kind === 'flow' && labels.some(Boolean)) {
      var count = Math.min(labels.length, 10);
      svg = canvas(360, 64 * count, figure);
      labels.slice(0, count).forEach(function (text, i) {
        var y = 64*i+5, color = i === count-1 ? 'green' : i % 2 ? 'plum' : 'blue';
        var d = roughRect(51, y, 258, 37);
        wash(svg, d, color, .28);
        path(svg, d, color, 2.7);
        label(svg, 180, y+25, text, '', text.length > 25 ? 15 : 20);
        if (i < count-1) path(svg, 'M179 ' + (y+39) + ' q-5 8 0 19 m-6 -5 l6 5 l6 -6', 'plum', .7);
      });
    } else if (kind === 'clock') {
      svg = canvas(360, 145, figure);
      var face = 'M180 13 C208 12 232 32 232 64 C233 93 208 116 180 115 C150 117 126 93 128 64 C126 35 150 12 180 13 Z';
      wash(svg, face, 'gold', .6);
      path(svg, face, 'gold', 2.7, 2.9);
      for (var t = 0; t < 12; t++) {
        var a = t*Math.PI/6;
        path(svg, 'M' + (180+44*Math.sin(a)) + ' ' + (64-44*Math.cos(a)) + ' L' + (180+(t%3 ? 41 : 36)*Math.sin(a)) + ' ' + (64-(t%3 ? 41 : 36)*Math.cos(a)), 'gold', .18, 1.6);
      }
      if (values.length && values[0] !== '' && Number.isFinite(Number(values[0]))) {
        var hours = Number(values[0]), mins = Number(values[1]) || 0;
        var hourAngle = (hours%12+mins/60)*Math.PI/6, minAngle = mins*Math.PI/30;
        path(svg, 'M180 64 L' + (180+23*Math.sin(hourAngle)) + ' ' + (64-23*Math.cos(hourAngle)), 'blue', 1.2, 3.3);
        path(svg, 'M180 64 L' + (180+33*Math.sin(minAngle)) + ' ' + (64-33*Math.cos(minAngle)), 'blue', 1.2, 2.3);
        point(svg, 180, 64, 'blue');
      }
      label(svg, 180, 139, labels[0], 'blue');
    } else if (kind === 'triangle') {
      var sides=values.map(Number);
      if(sides.length!==3 || !sides.every(function(v){return Number.isFinite(v)&&v>0;}) || sides[0]+sides[1]<=sides[2] || sides[0]+sides[2]<=sides[1] || sides[1]+sides[2]<=sides[0]) return diagramFallback(figure,labels);
      var base=sides[0], left=sides[1], right=sides[2], top=(left*left+base*base-right*right)/(2*base), height=Math.sqrt(Math.max(0,left*left-top*top));
      var lo=Math.min(0,top), hi=Math.max(base,top), k=Math.min(240/(hi-lo),120/height), x0=60-lo*k, x1=x0+base*k, xt=x0+top*k, yt=150-height*k;
      svg=canvas(360,190,figure);
      path(svg,'M'+x0+' 150 L'+xt+' '+yt+' L'+x1+' 150 Z','blue',4);
      label(svg,(x0+x1)/2,174,String(base),'green',15);
      label(svg,(x0+xt)/2-15,(150+yt)/2,String(left),'blue',15);
      label(svg,(x1+xt)/2+15,(150+yt)/2,String(right),'gold',15);
    } else if (kind === 'number_line') {
      var pts=values.length?values.map(Number):labels.map(function(v){return Number(v.replace(/−/g,'-'));});
      if(!pts.length || !pts.every(Number.isFinite))return diagramFallback(figure,labels);
      pts=Array.from(new Set(pts)).sort(function(a,b){return a-b;});
      var low=Math.min(0,pts[0]), high=Math.max(0,pts[pts.length-1]); if(low===high){low--;high++;}
      svg=canvas(360,103,figure);
      path(svg,'M20 46 H340 M28 39 L20 46 L28 53 M332 39 L340 46 L332 53','blue',2.7);
      var prev=-100;
      pts.forEach(function(v){var x=43+(v-low)/(high-low)*274;path(svg,'M'+x+' 38 V55','blue',.65);if(x-prev>=28){label(svg,x,79,String(v),'green',15);prev=x;}});
    } else if (kind === 'atom') {
      var shells=values.map(Number);
      if(!shells.length || !shells.every(function(v,i){return Number.isInteger(v)&&v>=0&&v<=Math.min(32,2*(i+1)*(i+1));}) || shells.length>4)return diagramFallback(figure,labels);
      svg=canvas(360,280,figure);
      point(svg,180,130,'gold');
      shells.forEach(function(n,i){var radius=27+24*i;path(svg,'M'+(180-radius)+' 130 a'+radius+' '+radius+' 0 1 0 '+(2*radius)+' 0 a'+radius+' '+radius+' 0 1 0 '+(-2*radius)+' 0','blue',1.5,1.4);for(var j=0;j<n;j++){var angle=2*Math.PI*j/n;point(svg,180+radius*Math.cos(angle),130+radius*Math.sin(angle),'plum');}});
      label(svg,180,265,(labels[0]||'')+' '+shells.join(' / '),'',16);
    } else if (kind === 'cell') {
      return diagramFallback(figure,labels);
    } else if (kind === 'circuit') {
      var nums=values.map(Number);
      if(nums.length!==3||!nums.every(Number.isFinite)||nums[2]<=0||Math.abs(nums[0]-nums[1]*nums[2])>Math.max(.01,Math.abs(nums[0])*.02))return diagramFallback(figure,labels);
      svg=canvas(360,210,figure);
      path(svg,'M155 160 H55 V45 H130 M230 45 H305 V160 H205 M130 45 l10 -10 15 20 15 -20 15 20 15 -20 15 20 15 -10 M155 140 V180 M175 150 V170 M175 160 H205','blue',4);
      label(svg,180,24,'R = '+nums[2]+' Ω','',16);label(svg,180,201,'V = '+nums[0]+' V','',16);label(svg,280,95,'I = '+nums[1]+' A','green',15);
    } else if (kind === 'reaction' || kind === 'timeline') {
      if(!labels.length)return diagramFallback(figure,labels);
      svg=canvas(360,64*labels.length,figure);
      labels.forEach(function(v,i){var y=64*i+5;path(svg,roughRect(30,y,300,40),'blue',1.4);label(svg,180,y+26,v,'',v.length>30?12:17);if(i<labels.length-1)path(svg,'M180 '+(y+42)+' v16 m-5 -5 l5 5 5 -5','plum',.5);});
    } else if (kind === 'pie_chart') {
      var pie = values.map(Number);
      if(pie.length>6 || pie.length!==labels.length || !pie.every(function(v){return Number.isFinite(v)&&v>=0;}) || !pie.some(function(v){return v>0;}))return diagramFallback(figure,labels);
      if (pie.length < 2) {
        if (!title && !labels.some(Boolean)) return null;
        return diagramFallback(figure, labels);
      }
      var pieTotal = pie.reduce(function (a, b) { return a + b; }, 0) || 1;
      var cx = 118, cy = 80, rr = 52, angle = -Math.PI / 2, palette = ['blue', 'plum', 'green', 'gold'];
      svg = canvas(360, 170);
      pie.slice(0, 6).forEach(function (v, i) {
        if(v===0)return;
        var a0 = angle, a1 = angle + (v / pieTotal) * Math.PI * 2;
        angle = a1;
        var large = a1 - a0 > Math.PI ? 1 : 0;
        var x0 = cx + rr * Math.cos(a0), y0 = cy + rr * Math.sin(a0);
        var x1 = cx + rr * Math.cos(a1), y1 = cy + rr * Math.sin(a1);
        var d = 'M' + cx + ' ' + cy + ' L' + x0 + ' ' + y0 + ' A' + rr + ' ' + rr + ' 0 ' + large + ' 1 ' + x1 + ' ' + y1 + ' Z';
        if(v===pieTotal)d='M'+(cx-rr)+' '+cy+' a'+rr+' '+rr+' 0 1 0 '+(2*rr)+' 0 a'+rr+' '+rr+' 0 1 0 '+(-2*rr)+' 0 Z';
        wash(svg, d, palette[i % 4], .35);
        path(svg, d, palette[i % 4], 1.2, 1.9);
        if (labels[i]) {
          label(svg, 236, 42 + i * 24, labels[i], palette[i % 4], 16);
          path(svg, 'M219 ' + (37 + i * 24) + ' q6 -3 11 0 q-5 6 -11 2 Z', palette[i % 4], .4, 1.5);
        }
      });
    } else if (kind === 'molecule') {
      // Limited to known connectivity. These are bond diagrams, not scale models.
      var formula = (labels[0] || '').normalize('NFKC').replace(/\s/g,'');
      var molecules = {
        H2O: [['H',102,145],['O',180,85],['H',258,145]],
        CO2: [['O',82,110],['C',180,110],['O',278,110]],
        H2: [['H',120,110],['H',240,110]],
        O2: [['O',120,110],['O',240,110]],
        N2: [['N',120,110],['N',240,110]],
        HCl: [['H',120,110],['Cl',240,110]],
        NH3: [['N',180,100],['H',91,140],['H',180,28],['H',269,140]],
        CH4: [['C',180,104],['H',85,104],['H',180,28],['H',275,104],['H',180,174]]
      };
      if (!Object.prototype.hasOwnProperty.call(molecules,formula)) return diagramFallback(figure,labels);
      var atoms = molecules[formula];
      svg = canvas(360,formula==='CH4'?247:215,figure);
      atoms.forEach(function(a,i) {
        if (i>0) {
          var prev=atoms[formula==='CH4'||formula==='NH3'?0:i-1], theta=Math.atan2(a[2]-prev[2],a[1]-prev[1]);
          var dx=24*Math.cos(theta),dy=24*Math.sin(theta);
          (formula==='N2' ? [-7,0,7] : formula==='O2'||formula==='CO2' ? [-4,4] : [0]).forEach(function(offset) {
            path(svg,'M'+(prev[1]+dx)+' '+(prev[2]+dy+offset)+' L'+(a[1]-dx)+' '+(a[2]-dy+offset),'blue',1.3);
          });
        }
        label(svg,a[1],a[2]+8,a[0],a[0]==='O'?'plum':'',26);
      });
      label(svg,180,formula==='CH4'?232:201,formula,'blue',15);
    } else if (kind === 'cuboid') {
      if (values.length!==3 || !values.every(function(n){return Number.isFinite(n)&&n>0&&n<1e9;})) return diagramFallback(figure,labels);
      // Oblique projection of eight vertices with hidden edges distinguished.
      var factor=Math.min(245/(values[0]+values[2]*.5),160/(values[1]+values[2]*.35));
      var w=values[0]*factor,h=values[1]*factor,dx=values[2]*factor*.5,dy=values[2]*factor*.35;
      if (Math.min(w,h,dx,dy)<3) return diagramFallback(figure,labels);
      var left=180-(w+dx)/2,bottom=118+(h+dy)/2;
      svg=canvas(360,240,figure);
      var vertices=[];
      for (var i=0;i<8;i++) vertices.push([left+(i&1?w:0)+(i&4?dx:0),bottom-(i&2?h:0)-(i&4?dy:0)]);
      vertices.forEach(function(a,i){
        [1,2,4].forEach(function(bit){
          if (i&bit) return;
          var b=vertices[i|bit],hidden=i===4||(i|bit)===4;
          var edge=path(svg,'M'+a.join(' ')+' L'+b.join(' '),hidden?'plum':'blue',.7,hidden?1.1:2);
          if (hidden) {edge.setAttribute('stroke-dasharray','.05 .05');edge.style.opacity='.45';}
        });
      });
      label(svg,left+w/2,bottom+21,String(values[0]),'',15);
      label(svg,left-19,bottom-h/2,String(values[1]),'',15);
      label(svg,left+w+dx/2+18,bottom-dy/2+14,String(values[2]),'',15);
    } else if (kind === 'graph' || kind === 'plot' || kind === 'complex_plane' || kind === 'vector') {
      var complex = kind === 'complex_plane';
      var vector = kind === 'vector';
      var gNums = values.map(function(v) { return v !== '' && v != null ? Number(v) : NaN; });
      if (!gNums.length || !gNums.every(Number.isFinite) || diagram.values.length!==gNums.length) return diagramFallback(figure,labels);
      var pairs = [];
      if (complex) {
        if (gNums.length!==2) return diagramFallback(figure,labels);
        pairs = [[gNums[0],gNums[1]]];
      } else if (vector) {
        if (gNums.length!==4 || (gNums[0]===gNums[2] && gNums[1]===gNums[3])) return diagramFallback(figure,labels);
        pairs=[[gNums[0],gNums[1]],[gNums[2],gNums[3]]];
      } else {
        var xs = diagram.xValues;
        if (xs!=null && (!Array.isArray(xs) || xs.length!==gNums.length ||
            !xs.every(function(x,i){return Number.isFinite(x)&&(!i||x>xs[i-1]);}))) return diagramFallback(figure,labels);
        pairs = gNums.map(function(v,i){return [xs ? xs[i] : i,v];});
      }
      if (pairs.some(function(p){return Math.max(Math.abs(p[0]),Math.abs(p[1]))>1e12;})) return diagramFallback(figure,labels);
      var extent = Math.max(2, ...pairs.map(function(p){return Math.max(Math.abs(p[0]),Math.abs(p[1]));}));
      var unit = Math.pow(10,Math.floor(Math.log10(extent)));
      var step = Math.ceil(extent/unit/3)*unit;
      var bound = Math.ceil(extent/step)*step + step;
      var cx = 180, cy = 145, scale = 105/bound;
      function px(v){return cx+v*scale;}
      function py(v){return cy-v*scale;}
      svg = canvas(360,290,figure);
      path(svg,'M65 145 H295 M180 260 V30','',2,2);
      path(svg,'M295 145 l-8 -5 m8 5 l-8 5 M180 30 l-5 8 m5 -8 l5 8','',.6,1.8);
      label(svg,305,132,complex?'Re':'x','',15);
      label(svg,200,26,complex?'Im':'y','',15);
      label(svg,168,160,'0','',12);
      for(var t=-bound+step;t<bound;t+=step){
        if(Math.abs(t)<step*.0001)continue;
        var tick=String(Number(t.toPrecision(6)));
        path(svg,'M'+px(t)+' 141 v8 M176 '+py(t)+' h8','',.15,1);
        label(svg,px(t),163,tick,'',12);
        label(svg,163,py(t)+4,tick,'',12);
      }
      if (vector) {
        var ax=px(gNums[0]),ay=py(gNums[1]),bx=px(gNums[2]),by=py(gNums[3]);
        var angle=Math.atan2(by-ay,bx-ax),len=Math.min(11,Math.hypot(bx-ax,by-ay)*.4);
        path(svg,'M'+ax+' '+ay+' L'+bx+' '+by,'blue',2.2,2.6);
        [-.45,.45].forEach(function(d){
          path(svg,'M'+bx+' '+by+' L'+(bx-len*Math.cos(angle+d))+' '+(by-len*Math.sin(angle+d)),'blue',.55,2.6);
        });
        label(svg,180,281,'('+gNums[0]+', '+gNums[1]+') → ('+gNums[2]+', '+gNums[3]+')','blue',14);
      } else if(complex && pairs.length){
        var p=pairs[0], x=px(p[0]), y=py(p[1]);
        path(svg,'M'+cx+' '+cy+' L'+x+' '+y,'blue',2.2,2.5);
        point(svg,x,y,'blue');
        label(svg,180,282,'z = '+p[0]+(p[1]<0?' − ':' + ')+Math.abs(p[1])+'i','blue',16);
      } else if(!complex && pairs.length){
        if(pairs.length>1)path(svg,pairs.map(function(p,i){return (i?'L':'M')+px(p[0])+' '+py(p[1]);}).join(' '),'blue',2.8);
        pairs.forEach(function(p){point(svg,px(p[0]),py(p[1]),'blue');});
      }
    } else if (['bar','bar_chart','line','line_chart'].indexOf(kind)>=0) {
      var nums = values.slice(0, 8).map(function (v) { return v !== '' && v != null ? Number(v) : NaN; });
      if (!nums.length || nums.some(function (v) { return !Number.isFinite(v); })) return title || labels.some(Boolean) ? diagramFallback(figure, labels) : null;
      svg = canvas(360, 173, figure);
      var max = Math.max(0, Math.max.apply(null, nums)), min = Math.min(0, Math.min.apply(null, nums));
      var scale = Math.max(1, Math.abs(max), Math.abs(min));
      function py(v) { return 132 - ((v/scale - min/scale) / (max/scale - min/scale || 1))*104; }
      var zero = py(0), spacing = 276 / nums.length;
      path(svg, 'M24 16 Q26 77 24 137 M25 ' + zero + ' Q156 ' + (zero+.8) + ' 342 ' + zero, '', 2.15);
      var points = [];
      nums.forEach(function (v, i) { points.push([50+spacing*(i+.25), py(v)]); });
      if (kind !== 'bar' && kind !== 'bar_chart' && points.length > 1) {
        path(svg, points.map(function (xy, i) { return (i ? 'L' : 'M') + xy.join(' '); }).join(' '), 'blue', 3);
      }
      points.forEach(function (p, i) {
        if ((kind === 'bar' || kind === 'bar_chart') && p[1] !== zero) {
          var bar = roughRect(p[0]-spacing*.24, Math.min(p[1], zero), spacing*.48, Math.max(1, Math.abs(zero-p[1])));
          wash(svg, bar, 'blue', .3);
          path(svg, bar, 'blue', 1.3);
        } else point(svg, p[0], p[1], 'blue');
        label(svg, p[0], p[1] > zero ? p[1]+14 : p[1]-8, clean(values[i]), 'blue', 14);
        label(svg, p[0], 162, labels[i], '', 14);
      });
    }
    if (!svg) return diagramFallback(figure,labels);
    if (svg) { if (!svg.parentNode) figure.appendChild(svg); svg.classList.add('ink-figure-svg'); }
    var desc = [title].concat(labels, Array.isArray(diagram.xValues) ? diagram.xValues.map(function(x,i){return "("+x+", "+values[i]+")";}) : values.map(clean)).filter(Boolean).join('، ');
    if (desc) {
      figure.setAttribute('role', 'img');
      figure.setAttribute('aria-label', desc);
    }
    return figure;
  }
  function diagramFallback(figure, labels) {
    var pts = labels.filter(Boolean);
    var note = html('p', 'ink-copy', document.documentElement.dir === 'rtl' ? 'تعذر عرض المخطط بدقة.' : 'Diagram cannot be displayed accurately.');
    figure.appendChild(beat(note, 'write', 1.2));
    if (pts.length) figure.appendChild(beat(html('p', 'ink-copy', pts.join(' • ')), 'write', 1.8));
    return figure;
  }
  function tableRule(parent, inner) {
    var svg = canvas(360, 8, parent);
    svg.classList.add('ink-table-rule');
    svg.setAttribute('preserveAspectRatio', 'none');
    path(svg, inner ? 'M0 4 Q94 2.6 172 4.2 T360 4' : 'M0 4 Q96 5.6 180 3.1 T360 4', '', 1.4, 1.65);
    return svg;
  }
  function makeTable(table, clean) {
    if (!table || !Array.isArray(table.headers) || !table.headers.length) return null;
    var headers = table.headers;
    var rows = Array.isArray(table.rows) ? table.rows.filter(Array.isArray) : [];
    if (headers.length > 4) {
      // Break very wide tables into readable panels, repeating the row key.
      var grouped = html('div','ink-table-groups');
      for (var i = 1; i < headers.length; i += 3) {
        var pane = makeTable({headers:[headers[0]].concat(headers.slice(i,i+3)),rows:rows.map(function(row) { return [row[0]].concat(row.slice(i,i+3)); }),title:i===1 ? (table.title || table.caption) : ''},clean);
        grouped.appendChild(pane);
      }
      return grouped;
    }
    var wrap = html('div', 'ink-table-scroll');
    var inner = html('div', 'ink-table-board');
    inner.style.setProperty('--ink-cols', headers.length);
    var tbl = html('table', 'ink-table');
    var title = clean(table.title || table.caption);
    if (title) {
      wrap.appendChild(beat(html('p', 'ink-heading', title), 'write', 1.1));
      tbl.setAttribute('aria-label', title);
    }
    wrap.appendChild(inner);
    var thead = html('thead'), tbody = html('tbody');
    tbl.append(thead, tbody);
    var sides = canvas(360, 120, inner);
    sides.classList.add('ink-table-sides');
    sides.setAttribute('preserveAspectRatio', 'none');
    path(sides, 'M0.9 2 Q1.6 37 1 61 Q0.5 87 1.2 118', '', 1.65, 1.8);
    path(sides, 'M358.4 2 Q357.3 32 358.5 58 Q359 83 358.5 118', '', 1.65, 1.8);
    for (var i = 1; i < headers.length; i++) {
      var x = 360*i/headers.length;
      path(sides, 'M' + x + ' 2 Q' + (x-1.5) + ' 28 ' + x + ' 59 Q' + (x+1.5) + ' 84 ' + x + ' 118', '', 1.5, 1.45);
    }
    function addRule(host) {
      var tr = html('tr','ink-rule-row');
      tr.setAttribute('aria-hidden', 'true');
      var td = html('td');
      td.colSpan = headers.length;
      tableRule(td, true);
      tr.appendChild(td);
      host.appendChild(tr);
    }
    function addRow(host, cells, header) {
      var tr = html('tr', header ? 'ink-col-labels' : 'ink-value-row');
      headers.forEach(function (_, i) {
        var td = html(header ? 'th' : 'td');
        if (header) td.scope = 'col';
        var content = html('span', 'ink-cell-copy', clean(cells[i]));
        content.dir = 'auto';
        td.appendChild(beat(content, 'write', .95));
        tr.appendChild(td);
      });
      host.appendChild(tr);
      addRule(host);
    }
    addRule(thead);
    addRow(thead, headers, true);
    rows.forEach(function (row) { addRow(tbody, row, false); });
    inner.appendChild(tbl);
    return wrap;
  }
  /* ---- Light math formatter: LaTeX-ish source -> readable board markup ---- */
  var MATH_COMMANDS = {
    implies: '⇒', impliedby: '⇐', iff: '⇔', longrightarrow: '⟶', Longrightarrow: '⟹', longleftarrow: '⟵', Longleftrightarrow: '⟺', mapsto: '↦', gets: '←', lvert: '|', rvert: '|', mid: '|', not: '¬', land: '∧', lor: '∨', 
    times: '×', div: '÷', cdot: '·', pm: '±', mp: '∓', leq: '≤', le: '≤', geq: '≥', ge: '≥',
    neq: '≠', ne: '≠', approx: '≈', equiv: '≡', infty: '∞', pi: 'π', alpha: 'α', beta: 'β',
    gamma: 'γ', delta: 'δ', theta: 'θ', lambda: 'λ', mu: 'μ', sigma: 'σ', phi: 'φ', omega: 'ω',
    degree: '°', angle: '∠', perp: '⊥', parallel: '∥', therefore: '∴', because: '∵',
    left: '', right: '', quad: ' ', qquad: '  ', ',': ' ', ';': ' ',
    to: '→', rightarrow: '→', leftarrow: '←', Rightarrow: '⇒', Leftarrow: '⇐',
    leftrightarrow: '↔', in: '∈', notin: '∉', subset: '⊂', cup: '∪', cap: '∩',
    forall: '∀', exists: '∃', sum: '∑', prod: '∏', int: '∫', partial: '∂',
    nabla: '∇', propto: '∝', sim: '∼', cong: '≅', dots: '…', ldots: '…', cdots: '⋯',
    Delta: 'Δ', Omega: 'Ω', Sigma: 'Σ', Theta: 'Θ', Pi: 'Π', Phi: 'Φ',
    Lambda: 'Λ', Mu: 'Μ', epsilon: 'ε', zeta: 'ζ', eta: 'η', iota: 'ι', kappa: 'κ',
    nu: 'ν', xi: 'ξ', rho: 'ρ', tau: 'τ', chi: 'χ', psi: 'ψ', upsilon: 'υ'
  };
  var MATH_FUNCTIONS = ['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos',
    'arctan', 'log', 'ln', 'lim', 'max', 'min', 'gcd', 'lcm', 'exp', 'det'];
  function readMathGroup(text, pos) {
    var i = pos;
    while (i < text.length && /\s/.test(text[i])) i++;
    var open = text[i], close = open === '{' ? '}' : open === '(' ? ')' : null;
    if (!close) return null;
    var depth = 0, start = i + 1;
    for (; i < text.length; i++) {
      if (text[i] === open) depth++;
      else if (text[i] === close) {
        depth--;
        if (!depth) return { text: text.slice(start, i), next: i + 1 };
      }
    }
    return null;
  }
  function readMathToken(text, pos) {
    var i = pos;
    while (i < text.length && /\s/.test(text[i])) i++;
    if (i >= text.length) return null;
    var j = i;
    if (/[0-9\u0660-\u0669]/.test(text[i])) {
      while (j < text.length && /[0-9\u0660-\u0669.]/.test(text[j])) j++;
    } else if (/[A-Za-z]/.test(text[i])) {
      j = i + 1;
    } else if (/[\u0620-\u064A]/.test(text[i])) {
      j = i + 1;
    } else {
      j = i + 1;
    }
    return { text: text.slice(i, j), next: j };
  }
  function mathFrac(num, den) {
    var wrap = html('span', 'ink-math');
    var top = html('span', 'ink-math-num');
    appendMath(top, num);
    var bottom = html('span', 'ink-math-den');
    appendMath(bottom, den);
    wrap.appendChild(top);
    wrap.appendChild(bottom);
    return wrap;
  }
  function mathSqrt(inner, index) {
    var wrap = html('span', 'ink-math-sqrt');
    if (index) wrap.appendChild(html('sup', 'ink-math-root-index', index));
    /* Draw the radical sign as a shape: check stroke + the bar continues
       over the radicand via its top border. */
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'ink-math-radical');
    svg.setAttribute('viewBox', '0 0 10 22');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    var stroke = document.createElementNS(NS, 'path');
    stroke.setAttribute('d', 'M.5 13.4 L2.6 11.7 L5 20.6 L9.4 1.1');
    stroke.setAttribute('fill', 'none');
    stroke.setAttribute('stroke', 'currentColor');
    stroke.setAttribute('stroke-width', '1.7');
    stroke.setAttribute('stroke-linecap', 'round');
    stroke.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(stroke);
    wrap.appendChild(svg);
    var radicand = html('span', 'ink-math-radicand');
    appendMath(radicand, inner);
    wrap.appendChild(radicand);
    return wrap;
  }
  /* English sentences and numbers read left-to-right; Arabic right-to-left. */
  function lineDir(text) {
    var t = String(text || '').replace(/[\s\d\u0660-\u0669\-–—+×÷=/().,،؛:!?\[\]{}"'|<>%$#@*&\\^_]+/g, '');
    if (!t) return 'ltr';
    return /[\u0620-\u064A\u066E-\u066F\u0671-\u06D3]/.test(t[0]) ? 'rtl' : 'ltr';
  }
  function appendDirectedText(host, text) {
    String(text || '').split(/\n/).forEach(function (line, i) {
      if (i) host.appendChild(document.createElement('br'));
      var span = html('span', 'ink-dir-run');
      span.dir = lineDir(line);
      span.textContent = line;
      host.appendChild(span);
    });
  }
  // Normalize legacy calculator notation before handing a formula to KaTeX.
  // Parse balanced parentheses so nested roots keep their original scope.
  function boardLatex(value, depth) {
    var source=String(value||'');
    if (depth>10 || source.length>4096) return source;
    var out='';
    for (var i=0;i<source.length;) {
      var m = /^(?:\\?(?:sqrt|cbrt)|√|∛)\s*(?=\()/i.exec(source.slice(i));
      if (m && (!i || !/[a-zA-Z\\]/.test(source[i-1]))) {
        var group=readMathGroup(source,i+m[0].length);
        if (group) {
          out+=(/cbrt|∛/i.test(m[0])?'\\sqrt[3]{':'\\sqrt{')+boardLatex(group.text,depth+1)+'}';
          i=group.next;
          continue;
        }
      }
      out+=source[i++];
    }
    return out.replace(/[٠-٩۰-۹]/g,function(c){return String(c.charCodeAt(0)&15);})
      .replace(/٫/g,'.').replace(/−/g,'-')
      .replace(/(^|[=+\- (])(\d+)\s*\/\s*(\d+)(?=$|[=+\- )])/g,'$1\\frac{$2}{$3}');
  }
  function appendMath(host, text) {
    var source = String(text || '');
    var parts = source.split(/(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$[^$\n]+?\$)/g);
    if (parts.length > 1) {
      parts.forEach(function (part, index) {
        if (!part) return;
        if (index % 2 === 0) {
          if (/[\\^_√∛]|\b(?:sqrt|cbrt)\s*\(/i.test(part)) appendMath(host, part);
          else host.appendChild(document.createTextNode(part));
          return;
        }
        var expression = part.replace(/^\$\$|\$\$|^\$|\$|^\\[([]|\\[)\]]$/g, '');
        var math = html('span', 'ink-math-line');
        math.dir = 'ltr';
        host.appendChild(math);
        if (window.katex && typeof window.katex.render === 'function') {
          try {
            window.katex.render(boardLatex(expression,0), math, {throwOnError:true, trust:false, maxExpand:100, maxSize:10});
            return;
          } catch (_) { math.replaceChildren(); }
        }
        appendMath(math, expression);
      });
      return;
    }
    var lines = source.split(/\n+/);
    lines.forEach(function (line, li) {
      line = line.replace(/^\s*\\\(([\s\S]*)\\\)\s*$/, '$1').replace(/^\s*\\\[([\s\S]*)\\\]\s*$/, '$1');
      if (!/[\u0620-\u064A]/.test(line)) line=boardLatex(line,0);
      var target = html('span', 'ink-math-line');
      target.dir = /[\u0620-\u064A]/.test(line) && !/[A-Za-z]/.test(line.replace(/\\[A-Za-z]+/g, '')) ? 'rtl' : 'ltr';
      host.appendChild(target);
      // Use KaTeX for mathematical lines, retaining the existing Arabic and legacy renderer.
      if (window.katex && typeof window.katex.render === 'function' &&
          !/[\u0600-\u06ff]/.test(line) &&
          !/\b(?:sqrt|cbrt)\s*\(|√/.test(line) &&
          (/\\[A-Za-z]+/.test(line) || !/\b[A-Za-z]{4,}\b/.test(line)) &&
          /[\\^_=+*/<>-]|[0-9]/.test(line)) {
        try {
          window.katex.render(line, target, {
            displayMode: false, throwOnError: true, trust: false,
            maxExpand: 100, maxSize: 10, strict: 'warn'
          });
          return;
        } catch (_) { target.replaceChildren(); }
      }
      // Mixed Arabic prose is not a KaTeX expression. Preserve prose and render
      // contiguous mathematical fragments independently, with bidi isolation.
      if (/[\u0600-\u06ff]/.test(line) && /\\[A-Za-z]+/.test(line)) {
        target.dir = 'rtl';
        var fragments = line.split(/([\u0600-\u06ff]+(?:[ \t]+[\u0600-\u06ff]+)*)/g);
        fragments.forEach(function (fragment) {
          if (!fragment) return;
          if (/[\u0600-\u06ff]/.test(fragment) || !/\\[A-Za-z]+/.test(fragment)) {
            target.appendChild(document.createTextNode(fragment));
          } else {
            var isolated = html('bdi', 'ink-math-line');
            isolated.dir = 'ltr';
            isolated.style.unicodeBidi = 'isolate';
            target.appendChild(isolated);
            appendMath(isolated, fragment.trim());
          }
        });
        return;
      }
      // Never approximate an unsupported TeX expression by dropping its commands.
      if (/\\[A-Za-z]+/.test(line)) {
        target.textContent = line;
        target.dir = 'ltr';
        target.style.whiteSpace = 'pre-wrap';
        target.style.overflowWrap = 'anywhere';
        return;
      }
      var buf = '';
      function flush() {
        if (buf) { target.appendChild(document.createTextNode(buf)); buf = ''; }
      }
      var i = 0;
      while (i < line.length) {
        var ch = line[i];
        if (ch === '\\') {
          var m = /^\\([A-Za-z]+|[,;:!])/.exec(line.slice(i));
          if (m) {
            var cmd = m[1];
            if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac') {
              var a = readMathGroup(line, i + m[0].length);
              var b = a && readMathGroup(line, a.next);
              if (a && b) { flush(); target.appendChild(mathFrac(a.text, b.text)); i = b.next; continue; }
            } else if (cmd === 'sqrt') {
              var afterSqrt = i + m[0].length;
              var rootIndex = '';
              var bracket = /^\s*\[([^\]]*)\]/.exec(line.slice(afterSqrt));
              if (bracket) { rootIndex = bracket[1]; afterSqrt += bracket[0].length; }
              var g = readMathGroup(line, afterSqrt) || readMathToken(line, afterSqrt);
              if (g) { flush(); target.appendChild(mathSqrt(g.text, rootIndex)); i = g.next; continue; }
              i = afterSqrt;
              continue;
            } else if (cmd === 'overline' || cmd === 'bar' || cmd === 'vec' || cmd === 'hat' || cmd === 'underline') {
              var decoGroup = readMathGroup(line, i + m[0].length) || readMathToken(line, i + m[0].length);
              if (decoGroup) {
                flush();
                var deco = html('span', cmd === 'underline' ? 'ink-math-underline' : 'ink-math-overline');
                deco.textContent = decoGroup.text;
                target.appendChild(deco);
                i = decoGroup.next;
                continue;
              }
            } else if (MATH_FUNCTIONS.indexOf(cmd) >= 0) {
              buf += cmd;
              i += m[0].length;
              continue;
            } else if (cmd === 'text' || cmd === 'mathrm' || cmd === 'operatorname' || cmd === 'mbox') {
              var txtGroup = readMathGroup(line, i + m[0].length);
              if (txtGroup) { buf += txtGroup.text; i = txtGroup.next; continue; }
            } else if (Object.prototype.hasOwnProperty.call(MATH_COMMANDS, cmd)) {
              buf += MATH_COMMANDS[cmd];
              i += m[0].length;
              continue;
            } else {
              /* Preserve unsupported notation rather than silently changing meaning. */
              buf += m[0];
              i += m[0].length;
              continue;
            }
          }
          i++;
          continue;
        }
        var plainRoot = /^(?:sqrt|cbrt)\s*\(/i.exec(line.slice(i));
        if (plainRoot && (i === 0 || !/[A-Za-z]/.test(line[i-1]))) {
          var start = i + plainRoot[0].length, end = start, depth = 1;
          while (end < line.length && depth) {
            if (line[end] === '(') depth++;
            else if (line[end] === ')') depth--;
            end++;
          }
          if (!depth) { flush(); target.appendChild(mathSqrt(line.slice(start, end-1), /^cbrt/i.test(plainRoot[0]) ? '3' : '')); i = end; continue; }
        }
        if (ch === '√') {
          var root = readMathGroup(line, i + 1) || readMathToken(line, i + 1);
          if (root) { flush(); target.appendChild(mathSqrt(root.text, '')); i = root.next; continue; }
        }
        if (ch === '^' || ch === '_') {
          var grp = readMathGroup(line, i + 1) || readMathToken(line, i + 1);
          if (grp) {
            flush();
            var el = document.createElement(ch === '^' ? 'sup' : 'sub');
            appendMath(el, grp.text);
            target.appendChild(el);
            i = grp.next;
            continue;
          }
        }
        if (ch === '/') {
          var left = /([0-9\u0660-\u0669]+|[A-Za-z])$/.exec(buf);
          var right = /^([0-9\u0660-\u0669]+|[A-Za-z])(?![A-Za-z0-9])/.exec(line.slice(i + 1));
          if (left && right) {
            buf = buf.slice(0, buf.length - left[1].length);
            flush();
            target.appendChild(mathFrac(left[1], right[1]));
            i += 1 + right[1].length;
            continue;
          }
        }
        buf += ch;
        i++;
      }
      flush();
    });
  }
  function makeFormula(blk, clean) {
    var text = clean(blk.formula);
    if (!text) return null;
    var box = html('div', 'ink-equation' + (blk.isFinal ? ' ink-is-final' : ''));
    var svg = canvas(360, 52, box);
    svg.classList.add('ink-formula-mark');
    svg.setAttribute('preserveAspectRatio', 'none');
    if (blk.isFinal) path(svg, 'M8 27 Q178 21 352 27', 'marker', 2.2, 38);
    var p = beat(html('p', 'ink-equation-copy'), 'write', 3.2);
    p.dir = 'ltr';
    appendMath(p, text);
    box.appendChild(p);
    path(svg, 'M23 46 Q150 48 239 45 T332 44', 'green', 1.7, 1.8);
    // Reveal the underline after the writing even though the marker and rule share a layer.
    svg.lastChild.dataset.inkLast = 'yes';
    return box;
  }
  /* Last pass: no raw LaTeX anywhere on the board - every leftover text node
     with a command/power/subscript is re-rendered as math symbols. */
  function formatMathEverywhere(root) {
    if (!root.querySelectorAll || typeof document.createTreeWalker !== 'function') return;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    var nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(function (node) {
      var t = node.nodeValue || '';
      if (!(/[\\^_√$]/.test(t) || /\b(?:sqrt|cbrt)\s*\(/i.test(t)) || !node.parentNode) return;
      if (node.parentNode.closest && node.parentNode.closest('svg, .ink-math-line, .katex')) return;
      var span = document.createElement('span');
      appendMath(span, t);
      node.parentNode.replaceChild(span, node);
    });
  }
  function render(host, data, clean, words, rtl, keepPrevious) {
    var entries = [], nodes = [];
    if (!keepPrevious) host.replaceChildren();
    function add(block) {
      if (!block || typeof block !== 'object') return;
      var type = ['diagram','table','formula','question'].indexOf(block.type) >= 0 ? block.type : 'text', content;
      if (type === 'question') {
        content = html('section', 'ink-followup-note');
        content.append(beat(html('h3', 'ink-heading', words.followUp), 'write', 1.15), beat(html('p', 'ink-copy', clean(block.text)), 'write', 1.9));
      } else if (type === 'diagram') content = renderDiagram(block.diagram, clean, rtl, words);
      else if (type === 'table') content = makeTable(block.table, clean);
      else if (type === 'formula') content = makeFormula(block, clean);
      var text = clean(block.text || block.speech);
      if (!content && text) {
        type = 'text';
        content = beat(html('p', 'ink-copy'), 'write', Math.min(12, 2 + text.length / 38));
        if (/[\\^_√]/.test(text) || /\b(?:sqrt|cbrt)\s*\(/i.test(text)) appendMath(content, text);
        else appendDirectedText(content, text);
      }
      if (!content) return;
      var item = html('div', 'ink-scene ink-scene-' + type);
      var focus = html('div', 'ink-focus');
      focus.appendChild(content);
      if (entries.length && (type !== 'text' || entries[entries.length-1].type === 'diagram')) item.appendChild(connector());
      item.appendChild(focus);
      nodes.push(item);
      var speech = type === 'question' ? '' : clean(block.speech || block.text || block.formula);
      if (!speech && type === 'diagram') speech = clean(block.diagram.title);
      if (!speech && type === 'table') speech = clean(block.table.title || block.table.caption);
      var marks = Array.from(item.querySelectorAll('[data-ink]'));
      marks = marks.filter(function(el) { return !el.dataset.inkLast; }).concat(marks.filter(function(el) { return !!el.dataset.inkLast; }));
      var total = 0, parts = marks.map(function (el) {
        var width = Number(el.dataset.inkWeight) || 1;
        var part = { el: el, start: total, end: total + width, value: -1 };
        total += width;
        return part;
      });
      entries.push({ el: item, focus: focus, type: type, parts: parts, weight: total, speech: speech, progress: -1 });
    }
    if (keepPrevious) add({type:'question',text:data.text || ''});
    var notes = entries.length;
    if (Array.isArray(data.blocks)) data.blocks.forEach(add);
    if (entries.length === notes && Array.isArray(data.steps)) data.steps.forEach(function (text) { add({ text: text }); });
    if (nodes.length) host.append.apply(host, nodes);
    formatMathEverywhere(host);
    nodes.forEach(function (item) {
      var p = item.querySelector('.ink-equation-copy');
      if (!p) return;
      var focus = item.querySelector('.ink-focus');
      function fit() {
        if (!p.isConnected) { if (observer) observer.disconnect(); return; }
        p.style.fontSize = '';
        var available = Math.max(0, focus.clientWidth - 24);
        var natural = p.scrollWidth;
        if (available && natural > available) {
          var base = parseFloat(getComputedStyle(p).fontSize);
          p.style.fontSize = Math.max(16, base * available / natural * .98) + 'px';
        }
      }
      var observer = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null;
      if (observer) observer.observe(focus);
      requestAnimationFrame(fit);
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
    });
    return entries;
  }
  function paint(entry, progress) {
    var next = Math.min(1, Math.max(0, progress));
    if (entry.progress === next) return;
    entry.progress = next;
    entry.parts.forEach(function (part) {
      var t = Math.min(1, Math.max(0, (next*entry.weight-part.start)/(part.end-part.start)));
      if (part.value === t) return;
      part.value = t;
      part.el.style.setProperty('--ink-p', t.toFixed(4));
      if (part.el.dataset.ink === 'write') part.el.style.clipPath = t >= 1 ? 'none' : '';
    });
  }
  window.LysnaInk = { render: render, paint: paint };
})();

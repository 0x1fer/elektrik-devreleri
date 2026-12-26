/* Elektrik Devreleri etkileşimli arayüzleri: çekirdek.
   Oynatıcı kullanan bileşenler çözümü baştan sona yürütüp "kare" (frame) listesi üretir; ortak oynatıcı bu
   kareleri oynatır, ileri/geri sarar ve kod panelinde ilgili satırı vurgular. */
(function () {
  'use strict';
  const V = (window.BZV = { reg: {} });

  // ------------------------------------------------------------ küçük yardımcılar
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const el = (tag, cls, html) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  };
  const reduced = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  V.esc = esc;
  V.el = el;

  // ------------------------------------------------------------ FLIP: anahtarlı öğeleri eski yerinden yeni yerine kaydır
  V.flip = function (box, html, dur) {
    const old = new Map();
    if (dur) box.querySelectorAll('[data-k]').forEach((e) => old.set(e.dataset.k, e.getBoundingClientRect()));
    box.innerHTML = html;
    if (!dur || !box.animate) return;
    box.querySelectorAll('[data-k]').forEach((e) => {
      const o = old.get(e.dataset.k);
      if (!o) {
        e.animate([{ opacity: 0, transform: 'scale(.7)' }, { opacity: 1, transform: 'none' }], { duration: dur, easing: 'ease-out' });
        return;
      }
      const n = e.getBoundingClientRect();
      const dx = o.left - n.left;
      const dy = o.top - n.top;
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5)
        e.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], {
          duration: dur,
          easing: 'cubic-bezier(.25,.8,.25,1)',
        });
    });
  };

  // ------------------------------------------------------------ oynatıcı
  const SPEEDS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5, 8];
  V.Player = function (host, cfg) {
    const P = this;
    P.cfg = cfg;
    P.frames = [];
    P.i = 0;
    P.timer = 0;
    P.speed = cfg.speed || 3;
    P.view = cfg.views ? cfg.views[0][0] : null;

    const card = el('div', 'viz-card');
    card.tabIndex = 0;
    const head = el('div', 'viz-head');
    P.msg = el('div', 'viz-msg');
    P.stats = el('div', 'viz-stats');
    head.append(P.msg, P.stats);
    if (cfg.views) {
      const seg = el('div', 'viz-seg');
      P.setView = (k) => {
        P.view = k;
        seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x.dataset.v === k));
      };
      cfg.views.forEach(([k, label]) => {
        const b = el('button', k === P.view ? 'on' : '', esc(label));
        b.type = 'button';
        b.dataset.v = k;
        b.onclick = () => {
          P.setView(k);
          P.show(0);
        };
        seg.append(b);
      });
      head.append(seg);
    }
    P.stage = el('div', 'viz-stage');
    if (cfg.stageClass) P.stage.classList.add(...cfg.stageClass.split(' '));
    const legend = el('div', 'viz-legend');
    (cfg.legend || []).forEach(([c, label]) => legend.append(el('span', '', `<i class="sw ${c}"></i>${esc(label)}`)));

    const prog = el('div', 'viz-prog');
    P.slider = el('input');
    P.slider.type = 'range';
    P.slider.min = 0;
    P.slider.value = 0;
    P.slider.setAttribute('aria-label', 'Adım');
    P.pct = el('span', 'viz-pct', '0%');
    prog.append(P.slider, P.pct);
    P.slider.oninput = () => {
      P.pause();
      P.go(+P.slider.value, 0);
    };

    const ctrl = el('div', 'viz-ctrl');
    const left = el('div', 'viz-cl');
    P.playBtn = el('button', 'viz-btn primary', 'Oynat');
    P.playBtn.type = 'button';
    P.playBtn.onclick = () => (P.timer ? P.pause() : P.play());
    const prev = el('button', 'viz-btn sq', '‹');
    prev.type = 'button';
    prev.title = 'Önceki adım';
    prev.onclick = () => {
      P.pause();
      P.go(P.i - 1);
    };
    const next = el('button', 'viz-btn sq', '›');
    next.type = 'button';
    next.title = 'Sonraki adım';
    next.onclick = () => {
      P.pause();
      P.go(P.i + 1);
    };
    left.append(P.playBtn, prev, next);
    (cfg.buttons || []).forEach(([label, fn, title]) => {
      const b = el('button', 'viz-btn', esc(label));
      b.type = 'button';
      if (title) b.title = title;
      b.onclick = () => fn(P);
      left.append(b);
    });
    P.stepLbl = el('span', 'viz-step', 'Adım 0 / 0');
    left.append(P.stepLbl);
    const right = el('div', 'viz-cr');
    const sp = el('label', 'viz-rng', '<span>Hız <b></b></span>');
    const spIn = el('input');
    spIn.type = 'range';
    spIn.min = 0;
    spIn.max = SPEEDS.length - 1;
    spIn.value = P.speed;
    const spLbl = sp.querySelector('b');
    const setSp = () => {
      P.speed = +spIn.value;
      spLbl.textContent = SPEEDS[P.speed] + '×';
      if (P.timer) {
        P.pause();
        P.play();
      }
    };
    spIn.oninput = setSp;
    sp.append(spIn);
    right.append(sp);
    if (cfg.size) {
      const sz = el('label', 'viz-rng', '<span>Boyut <b></b></span>');
      const szIn = el('input');
      szIn.type = 'range';
      szIn.min = cfg.size.min;
      szIn.max = cfg.size.max;
      szIn.value = cfg.size.val;
      const szLbl = sz.querySelector('b');
      szLbl.textContent = szIn.value + ' eleman';
      szIn.oninput = () => (szLbl.textContent = szIn.value + ' eleman');
      szIn.onchange = () => cfg.size.onChange(+szIn.value, P);
      P.sizeIn = szIn;
      sz.append(szIn);
      right.append(sz);
    }
    ctrl.append(left, right);
    P.ops = el('div', 'viz-ops');
    const code = el('div', 'viz-code');
    code.append(el('div', 'viz-code-h', 'KOD <span></span>'));
    P.codeTitle = code.querySelector('.viz-code-h span');
    P.codeBox = el('pre', '');
    code.append(P.codeBox);
    P.codeKey = null;

    card.append(head, P.stage, legend, prog, ctrl, P.ops);
    if (cfg.code) card.append(code);
    host.append(card);
    host.bzPlayer = P;
    setSp();

    card.addEventListener('keydown', (e) => {
      if (e.target !== card) return;
      if (e.key === 'ArrowRight') {
        P.pause();
        P.go(P.i + 1);
        e.preventDefault();
      } else if (e.key === 'ArrowLeft') {
        P.pause();
        P.go(P.i - 1);
        e.preventDefault();
      } else if (e.key === ' ') {
        P.timer ? P.pause() : P.play();
        e.preventDefault();
      }
    });
    P.card = card;
  };
  const PP = V.Player.prototype;
  PP.delay = function () {
    return 900 / SPEEDS[this.speed];
  };
  PP.dur = function () {
    return reduced() ? 0 : Math.min(480, this.delay() * 0.8);
  };
  PP.load = function (frames, autoplay) {
    this.pause();
    this.frames = frames;
    this.slider.max = Math.max(0, frames.length - 1);
    this.i = 0;
    this.show(0);
    if (autoplay) this.play();
  };
  PP.go = function (i, dur) {
    if (!this.frames.length) return;
    i = Math.max(0, Math.min(this.frames.length - 1, i));
    this.i = i;
    this.show(dur == null ? this.dur() : dur);
  };
  PP.show = function (dur) {
    const f = this.frames[this.i];
    if (!f) return;
    const N = this.frames.length;
    this.slider.value = this.i;
    const pct = N > 1 ? Math.round((100 * this.i) / (N - 1)) : 100;
    this.pct.textContent = pct + '%';
    this.slider.style.setProperty('--p', pct + '%');
    this.stepLbl.textContent = `Adım ${this.i + 1} / ${N}`;
    this.msg.innerHTML = f.msg || '';
    const st = this.cfg.stats || [];
    this.stats.innerHTML = st
      .filter(([k]) => f.st && f.st[k] != null)
      .map(([k, label, tip]) => `<span${tip ? ` title="${esc(tip)}"` : ''}>${esc(label)}: <b>${f.st[k]}</b></span>`)
      .join('<i>·</i>');
    this.cfg.render(f, dur || 0, this);
    if (this.cfg.code) this.hl(f);
    if (this.i >= N - 1 && this.timer) this.pause();
    this.playBtn.textContent = this.timer ? 'Duraklat' : this.i >= N - 1 && N > 1 ? 'Tekrar oynat' : 'Oynat';
  };
  PP.hl = function (f) {
    const key = f.code || 'main';
    if (key !== this.codeKey) {
      const c = this.cfg.code[key] || [];
      this.codeKey = key;
      this.codeTitle.textContent = this.cfg.codeTitles ? this.cfg.codeTitles[key] || '' : '';
      this.codeBox.innerHTML = c
        .map((ln, k) => `<span class="ln" data-n="${k + 1}"><i>${k + 1}</i>${hlCode(ln)}</span>`)
        .join('');
    }
    const lines = [].concat(f.line || []);
    this.codeBox.querySelectorAll('.ln').forEach((e) => e.classList.toggle('on', lines.includes(+e.dataset.n)));
  };
  PP.play = function () {
    if (this.i >= this.frames.length - 1) {
      this.i = 0;
      this.show(0);
    }
    clearInterval(this.timer);
    this.timer = setInterval(() => {
      if (this.i >= this.frames.length - 1) return this.pause();
      this.i++;
      this.show(this.dur());
    }, this.delay());
    this.playBtn.textContent = 'Duraklat';
  };
  PP.pause = function () {
    clearInterval(this.timer);
    this.timer = 0;
    const N = this.frames.length;
    this.playBtn.textContent = this.i >= N - 1 && N > 1 ? 'Tekrar oynat' : 'Oynat';
  };
  PP.say = function (html) {
    this.msg.innerHTML = html;
  };

  const KW = /\b(for|while|if|else|return|break|NULL|true|false|new|delete|void|int|double)\b/g;
  function hlCode(s) {
    let out = esc(s);
    const ci = out.indexOf('//');
    let tail = '';
    if (ci >= 0) {
      tail = '<span class="c">' + out.slice(ci) + '</span>';
      out = out.slice(0, ci);
    }
    out = out.replace(KW, '<span class="k">$1</span>').replace(/\b(\d+)\b/g, '<span class="n">$1</span>');
    return out + tail;
  }

  // ------------------------------------------------------------ kontrol satırı (giriş + düğmeler)
  V.opsRow = function (P, label, ph, hint, buttons, val) {
    const row = el('div', 'viz-row');
    if (label) row.append(el('span', 'viz-lbl', esc(label)));
    const inp = el('input', 'viz-in');
    inp.type = 'text';
    inp.placeholder = ph || '';
    if (val != null) inp.value = val;
    row.append(inp);
    buttons.forEach(([t, fn, cls]) => {
      const b = el('button', 'viz-btn' + (cls ? ' ' + cls : ''), esc(t));
      b.type = 'button';
      b.onclick = () => fn(inp.value, inp);
      row.append(b);
    });
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        buttons[0][1](inp.value, inp);
      }
    });
    if (hint) row.append(el('span', 'viz-hint', esc(hint)));
    P.ops.append(row);
    return inp;
  };
  V.btnRow = function (P, label, buttons) {
    const row = el('div', 'viz-row');
    if (label) row.append(el('span', 'viz-lbl', esc(label)));
    buttons.forEach(([t, fn, cls, title]) => {
      const b = el('button', 'viz-btn' + (cls ? ' ' + cls : ''), esc(t));
      b.type = 'button';
      if (title) b.title = title;
      b.onclick = () => fn(b);
      row.append(b);
    });
    P.ops.append(row);
    return row;
  };

  // ------------------------------------------------------------ başlatma (görünür olunca kur)
  V.init = function () {
    const boxes = document.querySelectorAll('.viz[data-viz]');
    const build = (box) => {
      if (box.dataset.ready) return;
      box.dataset.ready = '1';
      const f = V.reg[box.dataset.viz];
      if (!f) {
        box.textContent = 'Animasyon bulunamadı: ' + box.dataset.viz;
        return;
      }
      try {
        f(box, box.dataset.init || '');
      } catch (err) {
        box.textContent = 'Animasyon yüklenemedi.';
        console.error(err);
      }
    };
    if (!('IntersectionObserver' in window)) return boxes.forEach(build);
    const io = new IntersectionObserver(
      (es) =>
        es.forEach((e) => {
          if (e.isIntersecting) {
            io.unobserve(e.target);
            build(e.target);
          }
        }),
      { rootMargin: '400px 0px' }
    );
    boxes.forEach((b) => io.observe(b));
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(V.init));
  else setTimeout(V.init);
})();

/* Ortak devre çizim yardımcıları (SVG). Renkler viz/konuNN.css ve viz.css değişkenlerinden gelir, iki temada da çalışır.
   Kullanım: const D = BZV.D; D.svg(444, 280, D.tel([[0,0],[50,0]]) + D.kutu(80, 40, '1', { dik: true }), 'açıklama')
   Yönler: 'yukari' | 'asagi' | 'sol' | 'sag'.  Eleman boyu ELB, tel uçları eleman merkezinden ±ELB/2. */
(function () {
  'use strict';
  const V = window.BZV;
  const D = (V.D = {});
  const VEK = { yukari: [0, -1], asagi: [0, 1], sol: [-1, 0], sag: [1, 0] };
  const TERS = { yukari: 'asagi', asagi: 'yukari', sol: 'sag', sag: 'sol' };
  D.VEK = VEK;
  D.ters = (y) => TERS[y];
  D.azalt = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  // 2.5 → "2,5"; -3 → "−3"
  D.say = (x, b) => String(+x.toFixed(b == null ? 2 : b)).replace('-', '−').replace('.', ',');
  // "I_x = 2 A" → italik I, alt simge x. Alt simge yalnız tek harf ya da rakam dizisi.
  D.mat = (s) =>
    V.esc(s).replace(/([A-Za-z])_([A-Za-z0-9]+)/g, '<tspan font-style="italic">$1</tspan><tspan dy="4" font-size=".74em">$2</tspan><tspan dy="-4">&#8203;</tspan>');
  // Aynı yazım, HTML içinde
  D.html = (s) => V.esc(s).replace(/([A-Za-z])_([A-Za-z0-9]+)/g, '<i class="dv-i">$1</i><sub>$2</sub>');

  D.svg = (w, h, ic, ad) =>
    `<svg class="dv" viewBox="0 0 ${w} ${h}" role="img" aria-label="${V.esc(ad || 'Devre şeması')}" style="max-width:${Math.round(w * 1.3)}px">${ic}</svg>`;
  D.tel = (nok, cls) => `<polyline class="dv-tel ${cls || ''}" points="${nok.map((p) => p.join(',')).join(' ')}"/>`;
  D.dugum = (x, y) => `<circle class="dv-dug" cx="${x}" cy="${y}" r="3.6"/>`;
  D.yazi = (x, y, s, cls, hiza) =>
    `<text class="dv-y ${cls || ''}" x="${x}" y="${y}" text-anchor="${hiza || 'middle'}" dominant-baseline="central">${D.mat(s)}</text>`;
  // Akım oku: ucu (x, y) çevresinde, verilen yönde
  D.ok = (x, y, yon, cls) => {
    const a = { sag: 0, asagi: 90, sol: 180, yukari: 270 }[yon];
    return `<path class="dv-ok ${cls || ''}" d="M-7,-5.5 L7,0 L-7,5.5 Z" transform="translate(${x},${y}) rotate(${a})"/>`;
  };
  // Hareketli yükler: noktalı çizgi. hiz = saniyede piksel. prefers-reduced-motion'da style.css animasyonu durdurur.
  D.yuk = (nok, hiz, cls) =>
    hiz ? `<polyline class="dv-yuk ${cls || ''}" style="animation-duration:${(22 / hiz).toFixed(3)}s" points="${nok.map((p) => p.join(',')).join(' ')}"/>` : '';
  D.kutu = (x, y, ad, o) => {
    const dik = o && o.dik;
    const w = dik ? 30 : 46;
    const h = dik ? 46 : 30;
    return `<g class="dv-el ${(o && o.cls) || ''}"><rect x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" rx="3"/>${D.yazi(x, y, ad || '', 'dv-ad')}</g>`;
  };
  // tur: 'V' | 'I' (daire), 'cV' | 'cI' (baklava). yon: V'de + ucun yönü, I'da okun yönü.
  D.kaynak = (x, y, tur, yon, o) => {
    const [dx, dy] = VEK[yon];
    const r = 19;
    let s = tur[0] === 'c' ? `<path d="M${x},${y - 23} L${x + 23},${y} L${x},${y + 23} L${x - 23},${y} Z"/>` : `<circle cx="${x}" cy="${y}" r="${r}"/>`;
    if (tur.endsWith('V')) {
      const k = 8;
      const ar = (cx, cy) => `<path class="dv-im" d="M${cx - 4.5},${cy} h9 M${cx},${cy - 4.5} v9"/>`;
      const ek = (cx, cy) => `<path class="dv-im" d="M${cx - 4.5},${cy} h9"/>`;
      s += ar(x + dx * k, y + dy * k) + ek(x - dx * k, y - dy * k);
    } else {
      s += `<path class="dv-im" d="M${x - dx * 11},${y - dy * 11} L${x + dx * 5},${y + dy * 5}"/>`;
      s += `<path class="dv-imd" d="M-5,-5 L6,0 L-5,5 Z" transform="translate(${x + dx * 6},${y + dy * 6}) rotate(${{ sag: 0, asagi: 90, sol: 180, yukari: 270 }[yon]})"/>`;
    }
    return `<g class="dv-el ${(o && o.cls) || ''}">${s}</g>`;
  };
  // Akım elemana + uçtan mı giriyor? art: + ucun yönü, akim: akımın aktığı yön
  D.artidanGirer = (art, akim) => art === TERS[akim];

  // ------------------------------------------------ Konu 2 ile eklenen ortak yardımcılar
  // Direnç (zikzak). dik: dikey. Boyu 46, tel uçları merkezden ±23. Arkadaki dikdörtgen teli ve akan yükleri gizler.
  D.direnc = (x, y, o) => {
    const p = [[-23, 0], [-17, 0], [-14, -8], [-8, 8], [-2, -8], [4, 8], [10, -8], [15, 0], [23, 0]];
    const dik = o && o.dik;
    const n = p.map(([a, b]) => (dik ? [x - b, y + a] : [x + a, y + b]).join(',')).join(' ');
    const [w, h] = dik ? [24, 46] : [46, 24];
    return `<g class="dv-dir ${(o && o.cls) || ''}"><rect x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" rx="4"/><polyline points="${n}"/></g>`;
  };
  // Büyüklüğü uygun önekle yazar: D.onek(0.006, 'A') → "6 mA". 0 ve sonsuz da olur.
  D.onek = (x, birim, b) => {
    if (!isFinite(x)) return '∞ ' + birim;
    if (Math.abs(x) < 1e-15) return '0 ' + birim;
    const k = [[1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n']].find(([c]) => Math.abs(x) >= c * 0.9999995) || [1e-9, 'n'];
    return D.say(x / k[0], b == null ? 3 : b) + ' ' + k[1] + birim;
  };
  // Kart, kaydırıcı, seçim ve düğme (görünümleri konu01.css içindeki k1-* sınıfları)
  const el = V.el;
  D.kart = (host, ad, cls) => {
    const c = el('div', 'viz-card k1 ' + (cls || ''));
    c.setAttribute('role', 'group');
    c.setAttribute('aria-label', ad);
    host.append(c);
    return c;
  };
  D.kaydir = (ust, ad, o, fn) => {
    const l = el('label', 'k1-kay', `<span><span class="ad">${V.esc(ad)}</span> <output></output></span>`);
    const i = el('input');
    Object.assign(i, { type: 'range', min: o.min, max: o.max, step: o.step || 1 });
    i.value = o.val;
    l.append(i);
    ust.append(l);
    const cik = l.querySelector('output');
    const yaz = () => {
      cik.textContent = o.yaz(+i.value);
      i.setAttribute('aria-valuetext', cik.textContent);
      i.style.setProperty('--p', (100 * (i.value - i.min)) / (i.max - i.min) + '%');
    };
    i.oninput = () => {
      yaz();
      fn(+i.value);
    };
    yaz();
    return { el: l, set: (v) => ((i.value = v), yaz()) };
  };
  D.secim = (ust, ad, liste, ilk, fn) => {
    const s = el('div', 'viz-seg k1-seg');
    s.setAttribute('role', 'group');
    s.setAttribute('aria-label', ad);
    const sec = (k) =>
      s.querySelectorAll('button').forEach((b) => {
        b.classList.toggle('on', b.dataset.v === k);
        b.setAttribute('aria-pressed', b.dataset.v === k);
      });
    liste.forEach(([k, t]) => {
      const b = el('button', '', V.esc(t));
      b.type = 'button';
      b.dataset.v = k;
      b.onclick = () => {
        sec(k);
        fn(k);
      };
      s.append(b);
    });
    ust.append(s);
    sec(ilk);
    return sec;
  };
  D.dugme = (ust, t, fn, cls) => {
    const b = el('button', 'viz-btn ' + (cls || ''), V.esc(t));
    b.type = 'button';
    b.onclick = fn;
    ust.append(b);
    return b;
  };
  D.canli = () => {
    const m = el('div', 'k1-acik');
    m.setAttribute('aria-live', 'polite');
    return m;
  };

  // ------------------------------------------------ Konu 6 ile eklenen ortak yardımcılar
  // Toprak sembolü; (x, y) bağlandığı nokta
  D.toprak = (x, y, cls) => `<path class="dv-tel ${cls || ''}" d="M${x},${y} v10 M${x - 12},${y + 10} h24 M${x - 8},${y + 15} h16 M${x - 4},${y + 20} h8"/>`;
  // Düğüm gerilimleriyle çözücü. dal: {id, tip, u:[uç1, uç2], ...}
  //   R: R (ohm) · V: d, + uç u[0] · I: d, ok u[0]→u[1] · cV, cI: k·(V[ktr[0]] − V[ktr[1]])
  // Döner: {V: düğüm gerilimleri, I: elemanın içinden u[0]→u[1] akımları}; tek çözüm yoksa null
  D.dugumCoz = (dal, ref) => {
    const r = ref || '0';
    const dg = [...new Set(dal.flatMap((d) => [...d.u, ...(d.ktr || [])]))].filter((k) => k !== r);
    const kv = dal.filter((d) => d.tip.endsWith('V'));
    const n = dg.length + kv.length;
    const M = Array.from({ length: n }, () => Array(n + 1).fill(0));
    const ix = (k) => dg.indexOf(k);
    const ek = (s, k, v) => {
      if (s >= 0 && k >= 0) M[s][k] += v;
    };
    dal.forEach((d) => {
      const [p, q] = d.u.map(ix);
      const [a, b] = (d.ktr || []).map(ix);
      if (d.tip === 'R') [[p, p, 1], [p, q, -1], [q, q, 1], [q, p, -1]].forEach(([s, k, i]) => ek(s, k, i / d.R));
      else if (d.tip === 'I') {
        ek(p, n, -d.d);
        ek(q, n, d.d);
      } else if (d.tip === 'cI') [[p, a, 1], [p, b, -1], [q, a, -1], [q, b, 1]].forEach(([s, k, i]) => ek(s, k, i * d.k));
      else {
        const j = dg.length + kv.indexOf(d);
        [[p, j, 1], [q, j, -1], [j, p, 1], [j, q, -1]].forEach((x) => ek(...x));
        if (d.tip === 'V') M[j][n] = d.d;
        else [[j, a, -d.k], [j, b, d.k]].forEach((x) => ek(...x));
      }
    });
    for (let c = 0; c < n; c++) {
      let m = c;
      for (let i = c + 1; i < n; i++) if (Math.abs(M[i][c]) > Math.abs(M[m][c])) m = i;
      if (Math.abs(M[m][c]) < 1e-12) return null;
      [M[c], M[m]] = [M[m], M[c]];
      for (let i = 0; i < n; i++)
        if (i !== c) {
          const f = M[i][c] / M[c][c];
          for (let k = c; k <= n; k++) M[i][k] -= f * M[c][k];
        }
    }
    const x = M.map((s, i) => +(s[n] / s[i]).toFixed(10));
    const G = { [r]: 0 };
    dg.forEach((k, i) => (G[k] = x[i]));
    const I = {};
    dal.forEach((d) => {
      const f = (u) => G[u[0]] - G[u[1]];
      I[d.id] = d.tip === 'R' ? f(d.u) / d.R : d.tip === 'I' ? d.d : d.tip === 'cI' ? d.k * f(d.ktr) : x[dg.length + kv.indexOf(d)];
    });
    return { V: G, I };
  };

  // ------------------------------------------------ Konu 13 ile eklenen ortak yardımcılar
  // Dikey bobin ve kondansatör: boy 46, tel uçları merkezden ±23. AC kaynağı: daire içinde dalga, + ve − dışarıda (sol yan).
  D.bobin = (x, y, o) =>
    `<g class="dv-bob ${(o && o.cls) || ''}"><rect x="${x - 13}" y="${y - 23}" width="26" height="46" rx="4"/><path d="M${x},${y - 23} v3 ${'a6.6,5 0 0 1 0,10 '.repeat(4)} v3"/></g>`;
  D.kondansator = (x, y, o) =>
    `<g class="dv-bob ${(o && o.cls) || ''}"><rect x="${x - 15}" y="${y - 23}" width="30" height="46" rx="4"/><path d="M${x},${y - 23} V${y - 5} M${x - 14},${y - 5} h28 M${x - 14},${y + 5} h28 M${x},${y + 5} V${y + 23}"/></g>`;
  D.acKaynak = (x, y, o) =>
    `<g class="dv-el ${(o && o.cls) || ''}"><circle cx="${x}" cy="${y}" r="19"/><path class="dv-im" d="M${x - 11},${y} q5.5,-11 11,0 t11,0"/></g>` +
    D.yazi(x - 13, y - 29, '+', 'dv-pol') + D.yazi(x - 13, y + 29, '−', 'dv-pol');
})();

/* Konu 1 arayüzleri: elemanYon, kararAntrenmani, kazanc, ixDenge, tellegenAdim, dcAc */
(function () {
  'use strict';
  const V = window.BZV;
  const D = V.D;
  const el = V.el;
  const say = D.say;
  const UC = { yukari: 'üstteki', asagi: 'alttaki', sol: 'soldaki', sag: 'sağdaki' };
  const YON = { yukari: 'yukarı', asagi: 'aşağı', sol: 'sola', sag: 'sağa' };
  const AK = '<b class="k1-ak">AKTİF</b>';
  const PA = '<b class="k1-pa">PASİF</b>';

  // ---------------------------------------------------------------- ortak kart ve denetimler
  function kart(host, ad) {
    const c = el('div', 'viz-card k1');
    c.setAttribute('role', 'group');
    c.setAttribute('aria-label', ad);
    host.append(c);
    return c;
  }
  function kaydir(ust, ad, o, fn) {
    const l = el('label', 'k1-kay', `<span>${ad} <output></output></span>`);
    const i = el('input');
    i.type = 'range';
    i.min = o.min;
    i.max = o.max;
    i.step = o.step || 1;
    i.value = o.val;
    l.append(i);
    ust.append(l);
    const cik = l.querySelector('output');
    const yaz = () => {
      cik.textContent = o.yaz(+i.value);
      i.setAttribute('aria-valuetext', cik.textContent);
      i.style.setProperty('--p', (100 * (i.value - i.min)) / (i.max - i.min) + '%');
    };
    i.oninput = () => {
      yaz();
      fn(+i.value);
    };
    yaz();
    return {
      el: l,
      set(v) {
        i.value = v;
        yaz();
      },
      sinir(mn, mx, st) {
        i.min = mn;
        i.max = mx;
        i.step = st;
        yaz();
      },
      ad(t) {
        l.querySelector('span').firstChild.textContent = t + ' ';
      },
    };
  }
  function secim(ust, ad, liste, ilk, fn) {
    const s = el('div', 'viz-seg k1-seg');
    s.setAttribute('role', 'group');
    s.setAttribute('aria-label', ad);
    const sec = (k) =>
      s.querySelectorAll('button').forEach((b) => {
        b.classList.toggle('on', b.dataset.v === k);
        b.setAttribute('aria-pressed', b.dataset.v === k);
      });
    liste.forEach(([k, t]) => {
      const b = el('button', '', V.esc(t));
      b.type = 'button';
      b.dataset.v = k;
      b.onclick = () => {
        sec(k);
        fn(k);
      };
      s.append(b);
    });
    ust.append(s);
    sec(ilk);
    return sec;
  }
  function dugme(ust, t, fn, cls) {
    const b = el('button', 'viz-btn ' + (cls || ''), V.esc(t));
    b.type = 'button';
    b.onclick = fn;
    ust.append(b);
    return b;
  }
  const canli = () => {
    const m = el('div', 'k1-acik');
    m.setAttribute('aria-live', 'polite');
    return m;
  };

  // Tek elemanlı çizim. yon: çizilen okun yönü, I eksi olabilir. art: + ucun yönü.
  function tekEleman(s) {
    const dik = s.yon === 'yukari' || s.yon === 'asagi';
    const W = dik ? 250 : 330;
    const H = dik ? 250 : 170;
    const cx = W / 2;
    const cy = H / 2;
    const L = dik ? 108 : 145;
    const g = s.goster && s.I ? (s.aktif ? 'ak' : 'pa') : '';
    const a = dik ? [cx, cy - L] : [cx - L, cy];
    const b = dik ? [cx, cy + L] : [cx + L, cy];
    let o = D.tel([a, b]);
    if (s.goster && s.I) {
      const ileri = s.gercek === 'asagi' || s.gercek === 'sag';
      o += D.yuk(ileri ? [a, b] : [b, a], 14 + 16 * Math.abs(s.I));
    }
    if (s.tur === 'V') o += D.kaynak(cx, cy, 'V', s.art, { cls: g + ' dolu' });
    else if (s.tur === 'I') o += D.kaynak(cx, cy, 'I', s.yon, { cls: g + ' dolu' });
    else o += D.kutu(cx, cy, '', { dik, cls: g + ' dolu' });
    const [ax, ay] = D.VEK[s.art];
    const d = 40;
    if (dik) {
      o += D.yazi(cx - 26, cy + ay * d, '+', 'dv-pol') + D.yazi(cx - 26, cy - ay * d, '−', 'dv-pol');
      o += D.yazi(cx - 36, cy, say(s.V) + ' V', '', 'end');
      const oy = s.yon === 'yukari' ? cy + 78 : cy - 78;
      o += D.ok(cx, oy, s.yon) + D.yazi(cx + 16, oy, 'I = ' + say(s.I) + ' A', 'dv-akim', 'start');
    } else {
      o += D.yazi(cx + ax * d, cy + 22, '+', 'dv-pol') + D.yazi(cx - ax * d, cy + 22, '−', 'dv-pol');
      o += D.yazi(cx, cy + 36, say(s.V) + ' V');
      const ox = s.yon === 'sag' ? cx - 92 : cx + 92;
      o += D.ok(ox, cy, s.yon) + D.yazi(ox, cy - 22, 'I = ' + say(s.I) + ' A', 'dv-akim');
    }
    return D.svg(W, H, o, `Eleman: ${say(s.V)} V, artı uç ${UC[s.art]}; akım oku ${YON[s.yon]}, ${say(s.I)} A`);
  }
  function coz1(s) {
    s.gercek = s.I < 0 ? D.ters(s.yon) : s.yon;
    s.aktif = s.I !== 0 && !D.artidanGirer(s.art, s.gercek);
    s.P = s.V * Math.abs(s.I);
    return s;
  }
  // Kararın gerekçesi: hangi uçtan girip hangi uçtan çıkıyor
  function neden(s) {
    const gir = D.ters(s.gercek);
    const g = s.aktif ? '−' : '+';
    const c = s.aktif ? '+' : '−';
    let t = '';
    if (s.I < 0) t += `Ok ${YON[s.yon]} çizilmiş ama değer eksi: gerçekte ${say(-s.I)} A <b>${YON[s.gercek]}</b> akıyor. `;
    t += `Akım ${UC[gir]} <b>${g}</b> uçtan giriyor, ${UC[s.gercek]} <b>${c}</b> uçtan çıkıyor (<span class="k1-nw">${g} → ${c}</span>). `;
    return t + `Eleman ${s.aktif ? AK + ', güç verir.' : PA + ', güç çeker.'}`;
  }

  // ---------------------------------------------------------------- 1) akım yönü ve kutuplar
  V.reg.elemanYon = function (host) {
    const c = kart(host, 'Akım yönü ve kutuplara göre aktif ya da pasif');
    const s = { tur: 'kutu', V: 12, I: 2, yon: 'yukari', art: 'yukari', goster: true };
    let son = '';
    secim(c, 'Eleman türü', [['kutu', 'Kutu eleman'], ['V', 'Gerilim kaynağı'], ['I', 'Akım kaynağı']], 'kutu', (k) => {
      s.tur = k;
      son = 'tur';
      ciz();
    });
    const g = el('div', 'k1-iki');
    const sol = el('div', 'viz-stage k1-sahne');
    const sag = canli();
    g.append(sol, sag);
    c.append(g);
    const r1 = el('div', 'viz-row k1-sat');
    c.append(r1);
    dugme(r1, 'Akım okunu ters çevir', () => {
      s.yon = D.ters(s.yon);
      son = 'yon';
      ciz();
    }, 'primary-soft');
    dugme(r1, 'Kutupları ters çevir', () => {
      s.art = D.ters(s.art);
      son = 'art';
      ciz();
    }, 'primary-soft');
    const r2 = el('div', 'k1-kaylar');
    c.append(r2);
    kaydir(r2, 'Gerilim', { min: 1, max: 24, val: 12, yaz: (v) => say(v) + ' V' }, (v) => {
      s.V = v;
      son = '';
      ciz();
    });
    kaydir(r2, 'Akım', { min: -5, max: 5, step: 0.5, val: 2, yaz: (v) => say(v) + ' A' }, (v) => {
      s.I = v;
      son = '';
      ciz();
    });
    function ciz() {
      coz1(s);
      sol.innerHTML = tekEleman(s);
      const ek = {
        tur: 'Yalnız eleman türünü değiştirdin. Karar <b>değişmedi</b>, çünkü karar türe değil, akımın girdiği uca bağlı.',
        yon: 'Yalnız akım yönünü değiştirdin. Akım artık öbür uçtan giriyor, karar <b>tersine döndü</b>.',
        art: 'Yalnız kutupları değiştirdin. Akımın girdiği ucun işareti değişti, karar <b>tersine döndü</b>.',
      }[son];
      if (!s.I) {
        sag.innerHTML = '<p class="k1-hukum">Güç yok</p><p>Akım 0 A. Yük hareket etmiyor, <span class="k1-h">P = V · 0 = 0 W</span>. Eleman şu anda ne güç veriyor ne de çekiyor.</p>';
        return;
      }
      const isP = s.aktif ? -s.P : s.P;
      sag.innerHTML =
        `<p class="k1-hukum ${s.aktif ? 'ak' : 'pa'}">${s.aktif ? 'AKTİF: güç verir' : 'PASİF: güç çeker'}</p><p>${neden(s)}</p>` +
        `<p class="k1-h">P = V · I = ${say(s.V)} · ${say(Math.abs(s.I))} = <b>${say(s.P)} W</b></p>` +
        `<p class="k1-kck">İşaretli yazımda (akım + uçtan giriyor sayılırsa): P = ${say(isP)} W. ${isP < 0 ? 'Eksi: güç veriyor.' : 'Artı: güç çekiyor.'}</p>` +
        (ek ? `<p class="k1-not">${ek}</p>` : '');
    }
    ciz();
  };

  // ---------------------------------------------------------------- 2) karar antrenmanı
  V.reg.kararAntrenmani = function (host) {
    const c = kart(host, 'Aktif mi pasif mi antrenmanı');
    c.tabIndex = 0;
    const ust = el('div', 'k1-bas', '<b>Bu eleman aktif mi, pasif mi?</b><span class="k1-puan"></span>');
    const puan = ust.querySelector('.k1-puan');
    const g = el('div', 'k1-iki');
    const sol = el('div', 'viz-stage k1-sahne');
    const sag = canli();
    g.append(sol, sag);
    const r = el('div', 'viz-row k1-sat');
    c.append(ust, g, r);
    let s;
    let dogru = 0;
    let top = 0;
    let bitti = false;
    const bA = dugme(r, 'Aktif (A)', () => cevap(true), 'primary-soft');
    const bP = dugme(r, 'Pasif (P)', () => cevap(false), 'primary-soft');
    const bS = dugme(r, 'Sıradaki', yeni, 'primary');
    r.append(el('span', 'viz-hint', 'Kutu seçiliyken A ve P tuşları da çalışır.'));
    const rnd = (a) => a[Math.floor(Math.random() * a.length)];
    function yeni() {
      const y = rnd([['yukari', 'asagi'], ['yukari', 'asagi'], ['sol', 'sag']]);
      s = coz1({
        tur: rnd(['kutu', 'kutu', 'V', 'I']),
        yon: rnd(y),
        art: rnd(y),
        V: rnd([4, 5, 6, 8, 10, 12, 16, 18, 24]),
        I: rnd([1, 2, 3, 4, 5]) * (top >= 3 && Math.random() < 0.3 ? -1 : 1),
        goster: false,
      });
      bitti = false;
      bA.disabled = bP.disabled = false;
      bS.disabled = true;
      sol.innerHTML = tekEleman(s);
      sag.innerHTML = `<p>Akımın girdiği ucu bul. O uçta <b>−</b> mi var, <b>+</b> mı?</p>${s.I < 0 ? '<p class="k1-not">Dikkat: akımın değeri eksi. Önce gerçek yönü bul.</p>' : ''}`;
      puan.textContent = top ? `Doğru: ${dogru} / ${top}` : '';
    }
    function cevap(a) {
      if (bitti) return;
      bitti = true;
      top++;
      const d = a === s.aktif;
      if (d) dogru++;
      s.goster = true;
      sol.innerHTML = tekEleman(s);
      sag.innerHTML =
        `<p class="k1-hukum ${d ? 'ak' : 'pa'}">${d ? 'Doğru' : 'Yanlış'}</p><p>${neden(s)}</p>` +
        `<p class="k1-h">P = ${say(s.V)} · ${say(Math.abs(s.I))} = <b>${say(s.P)} W</b></p>` +
        (s.tur !== 'kutu' && !s.aktif ? '<p class="k1-not">Bu bir kaynak, ama ters bağlı: güç çekiyor.</p>' : '') +
        (s.tur === 'kutu' && s.aktif ? '<p class="k1-not">Kaynak olarak çizilmemiş, yine de güç veriyor.</p>' : '');
      puan.textContent = `Doğru: ${dogru} / ${top}`;
      bA.disabled = bP.disabled = true;
      bS.disabled = false;
      if (r.contains(document.activeElement)) bS.focus();
    }
    c.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'a' || k === 'p') cevap(k === 'a');
      else if (e.target === c && (e.key === 'Enter' || e.key === 'ArrowRight') && bitti) yeni();
      else return;
      e.preventDefault();
    });
    yeni();
  };

  // ---------------------------------------------------------------- 3) bağımlı kaynak ve kazanç
  const TUR = {
    vv: { ad: 'Gerilim → gerilim', uzun: 'gerilim kontrollü gerilim kaynağı', g: 'V_s', gb: 'V', c: 'V_o', cb: 'V', kb: '', gm: 10, km: 50, g0: 2, k0: 20 },
    iv: { ad: 'Akım → gerilim', uzun: 'akım kontrollü gerilim kaynağı', g: 'I_x', gb: 'A', c: 'V_o', cb: 'V', kb: ' V/A', gm: 10, km: 10, g0: 4, k0: 4 },
    vi: { ad: 'Gerilim → akım', uzun: 'gerilim kontrollü akım kaynağı', g: 'V_x', gb: 'V', c: 'I_o', cb: 'A', kb: ' A/V', gm: 10, km: 10, g0: 3, k0: 2 },
    ii: { ad: 'Akım → akım', uzun: 'akım kontrollü akım kaynağı', g: 'I_s', gb: 'mA', c: 'I_o', cb: 'mA', kb: '', gm: 10, km: 100, g0: 1, k0: 50 },
  };
  V.reg.kazanc = function (host) {
    const c = kart(host, 'Bağımlı kaynakta giriş ve kazanç');
    let t = 'vv';
    let gir = 2;
    let kaz = 20;
    const sec = secim(c, 'Bağımlı kaynak türü', Object.entries(TUR).map(([k, x]) => [k, x.ad]), 'vv', (k) => ayar(k, TUR[k].g0, TUR[k].k0));
    const sahne = el('div', 'viz-stage k1-sahne');
    const kay = el('div', 'k1-kaylar');
    const cub = el('div', 'k1-cub');
    const ac = canli();
    const r = el('div', 'viz-row k1-sat');
    c.append(sahne, kay, cub, ac, r);
    const kg = kaydir(kay, 'Giriş', { min: 0, max: 10, step: 0.5, val: 2, yaz: (v) => say(v) + ' ' + TUR[t].gb }, (v) => {
      gir = v;
      ciz();
    });
    const kk = kaydir(kay, 'Kazanç a', { min: 1, max: 50, val: 20, yaz: (v) => say(v) + TUR[t].kb }, (v) => {
      kaz = v;
      ciz();
    });
    dugme(r, 'Soru 2.1', () => ayar('vv', 2, 20));
    dugme(r, 'Soru 2.2', () => ayar('ii', 1, 50));
    dugme(r, 'Girişi iki katına çıkar', () => {
      if (gir * 2 > TUR[t].gm) return ac.append(el('p', 'k1-not', `Giriş kaydırıcısı en çok ${TUR[t].gm} ${TUR[t].gb}. Önce girişi küçült.`));
      const once = gir * kaz;
      gir *= 2;
      kg.set(gir);
      ciz();
      ac.append(el('p', 'k1-not', `Giriş iki katına çıktı, çıkış da iki katına çıktı: ${say(once)} ${TUR[t].cb} → ${say(gir * kaz)} ${TUR[t].cb}. Kazanç değişmedi.`));
    });
    function ayar(k, g, a) {
      t = k;
      gir = g;
      kaz = a;
      sec(k);
      kg.sinir(0, TUR[k].gm, 0.5);
      kk.sinir(1, TUR[k].km, 1);
      kg.set(g);
      kk.set(a);
      ciz();
    }
    function ciz() {
      const x = TUR[t];
      const cik = gir * kaz;
      let o = D.kutu(50, 90, '', {}).replace(/<rect[^>]*>/, '<rect x="10" y="40" width="82" height="100" rx="4"/>') + D.yazi(51, 90, 'Devre 1', 'dv-ad');
      if (x.gb === 'V') {
        o += D.tel([[92, 55], [150, 55]]) + D.tel([[92, 125], [150, 125]]) + D.dugum(150, 55) + D.dugum(150, 125);
        o += D.yazi(150, 72, '+', 'dv-pol') + D.yazi(150, 108, '−', 'dv-pol') + D.yazi(150, 90, x.g, 'dv-vur');
      } else {
        o += D.tel([[92, 55], [150, 55], [150, 125], [92, 125]]) + D.yuk([[92, 55], [150, 55], [150, 125], [92, 125]], gir ? 14 + 5 * gir : 0);
        o += D.ok(122, 55, 'sag') + D.yazi(122, 34, x.g, 'dv-vur');
      }
      o += `<path class="dv-bag" d="M172,90 H232"/>` + D.ok(236, 90, 'sag', 'soluk') + D.yazi(203, 74, 'kontrol', 'dv-k');
      if (x.c[0] === 'V') {
        o += D.tel([[356, 40], [300, 40], [300, 140], [356, 140]]) + D.dugum(356, 40) + D.dugum(356, 140);
        o += D.kaynak(300, 90, 'cV', 'yukari', { cls: 'dolu vur' });
        o += D.yazi(356, 58, '+', 'dv-pol') + D.yazi(356, 122, '−', 'dv-pol') + D.yazi(356, 90, x.c, 'dv-vur');
      } else {
        const yol = [[300, 140], [300, 40], [372, 40]];
        o += D.tel([...yol, [372, 140], [300, 140]]) + D.yuk([...yol, [372, 140], [300, 140]], cik ? 14 + Math.min(100, cik) : 0);
        o += D.kaynak(300, 90, 'cI', 'yukari', { cls: 'dolu vur' });
        o += D.ok(338, 40, 'sag') + D.yazi(338, 20, x.c, 'dv-vur');
        o += D.kutu(372, 90, '', { dik: true, cls: 'dolu' });
        o += D.yazi(394, 90, 'yük', 'dv-k', 'start');
      }
      o += D.yazi(270, 112, say(kaz) + x.g, '', 'end');
      sahne.innerHTML = D.svg(430, 160, o, `${x.uzun}, giriş ${say(gir)} ${x.gb}, kazanç ${say(kaz)}`);
      const mx = x.gm * x.km;
      const sat = (ad, d, b, cls, yz) => `<div class="k1-cs"><span>${D.html(ad)}</span><div class="k1-ct"><i class="${cls}" style="width:${yz}%"></i></div><b>${say(d)} ${b}</b></div>`;
      cub.innerHTML = sat('Giriş ' + x.g, gir, x.gb, 'gir', (100 * gir) / x.gm) + sat('Çıkış ' + x.c, cik, x.cb, 'cik', (100 * cik) / mx);
      ac.innerHTML =
        `<p class="k1-h">${D.html(x.c)} = a · ${D.html(x.g)} = ${say(kaz)}${x.kb} · ${say(gir)} ${x.gb} = <b>${say(cik)} ${x.cb}</b></p>` +
        `<p>Bu bir <b>${x.uzun}</b>. ${x.c[0] === 'V' ? 'Baklavanın içinde + ve − var, bu yüzden çıkış <b>gerilimdir</b>.' : 'Baklavanın içinde ok var, bu yüzden çıkış <b>akımdır</b>.'} ` +
        (x.kb ? `Kazancın birimi${x.kb}: ${x.gb === 'A' ? 'amperi volta' : 'voltu ampere'} çevirir.` : 'Giriş ile çıkışın birimi aynı, bu yüzden kazancın birimi yok.') +
        (gir ? '' : ' Giriş 0 olunca çıkış da 0 oldu: bağımlı kaynak girişsiz tek başına değer üretmez.') +
        '</p><p class="k1-kck">Çubuklar kendi en büyük değerlerine göre çizilir, uzunlukları birbiriyle karşılaştırılmaz.</p>';
    }
    ciz();
  };

  // ---------------------------------------------------------------- 4) Soru 3.3'te Ix'i dengeyle bulma
  V.reg.ixDenge = function (host) {
    const c = kart(host, 'Güç dengesiyle Ix bulma');
    const g = el('div', 'k1-iki');
    const sol = el('div', 'viz-stage k1-sahne');
    const sag = canli();
    g.append(sol, sag);
    const cub = el('div', 'k1-cub');
    const kay = el('div', 'k1-kaylar tek');
    c.append(g, cub, kay);
    const k = kaydir(kay, 'Denediğin akım', { min: 0.5, max: 7, step: 0.5, val: 2, yaz: (v) => say(v) + ' A' }, ciz);
    const r = el('div', 'viz-row k1-sat');
    c.append(r);
    dugme(r, 'Dengeyi göster', () => {
      k.set(4);
      ciz(4);
    }, 'primary-soft');
    function ciz(I) {
      const V2 = 4 * I;
      const ver = 24 * I;
      const p1 = 8 * I;
      const p2 = V2 * I;
      const cek = p1 + p2;
      const den = ver === cek;
      let o = D.tel([[60, 40], [290, 40], [290, 190], [60, 190], [60, 40]]);
      o += D.yuk([[60, 190], [60, 40], [290, 40], [290, 190], [60, 190]], 12 + 14 * I);
      o += D.kaynak(60, 115, 'V', 'yukari', { cls: 'dolu ak' }) + D.yazi(34, 115, '24 V', '', 'end');
      o += D.kutu(175, 40, '1', { cls: 'dolu pa' }) + D.yazi(175, 14, '8 V') + D.yazi(138, 58, '+', 'dv-pol') + D.yazi(212, 58, '−', 'dv-pol');
      o += D.kaynak(290, 115, 'cV', 'yukari', { cls: 'dolu pa' }) + D.yazi(320, 105, '4I_x', 'dv-vur', 'start') + D.yazi(320, 126, '= ' + say(V2) + ' V', '', 'start');
      o += D.ok(175, 190, 'sol') + D.yazi(175, 212, 'I_x = ' + say(I) + ' A', 'dv-akim');
      sol.innerHTML = D.svg(390, 226, o, `Soru 3.3 devresi, denenen akım ${say(I)} amper`);
      const y = (p) => (100 * p) / 252;
      cub.innerHTML =
        `<div class="k1-cs"><span>Verilen</span><div class="k1-ct"><i class="ak" style="width:${y(ver)}%"></i></div><b>${say(ver)} W</b></div>` +
        `<div class="k1-cs"><span>Çekilen</span><div class="k1-ct"><i class="pa" style="width:${y(p1)}%"></i><i class="pa2" style="width:${y(p2)}%"></i></div><b>${say(cek)} W</b></div>`;
      sag.innerHTML =
        `<p class="k1-hukum ${den ? 'ak' : 'pa'}">${den ? 'Denge tuttu' : 'Denge tutmadı'}</p>` +
        `<p class="k1-h">Verilen: 24 · ${say(I)} = <b>${say(ver)} W</b><br>Eleman 1: 8 · ${say(I)} = ${say(p1)} W<br>Bağımlı kaynak: (4 · ${say(I)}) · ${say(I)} = ${say(V2)} · ${say(I)} = ${say(p2)} W<br>Çekilen: ${say(p1)} + ${say(p2)} = <b>${say(cek)} W</b></p><p>` +
        (den
          ? 'Verilen güç çekilen güce eşit. Tellegen teoremi yalnız bu akıma izin veriyor: <b>I<sub>x</sub> = 4 A</b>.'
          : ver > cek
            ? `Kaynak ${say(ver - cek)} W fazla veriyor ve bu gücü alacak eleman yok. Böyle bir devre olamaz. Akımı <b>artır</b>: bağımlı kaynağın gücü akımın karesiyle büyür ve farkı kapatır.`
            : `Elemanlar, verilenden ${say(cek - ver)} W fazla çekiyor. Bu güç yoktan gelemez. Akımı <b>azalt</b>.`) +
        '</p>';
    }
    ciz(2);
  };

  // ---------------------------------------------------------------- 5) Tellegen soruları adım adım
  // yer: sol, orta, sag (dikey kollar), ust (üst yol), solO, sagO (orta yatay kol). art: + ucun yönü, akim: okun yönü.
  // I = null: bilinmeyen Io
  const e = (yer, tur, ad, kisa, Vd, I, art, akim, ek) => Object.assign({ yer, tur, ad, kisa, V: Vd, I, art, akim }, ek);
  const A41 = (vs, is, v3, i3, v4, i4, v1, i1, v2, i2, vr, ir) => [
    e('sol', 'V', vs + ' V kaynak', '', vs, is, 'yukari', 'yukari'),
    e('ust', 'kutu', 'Eleman 3', '3', v3, i3, 'sol', 'sag'),
    e('solO', 'kutu', 'Eleman 4', '4', v4, i4, 'sol', 'sag'),
    e('orta', 'kutu', 'Eleman 1', '1', v1, i1, 'yukari', 'asagi'),
    e('sagO', 'kutu', 'Eleman 2', '2', v2, i2, 'sol', 'sag'),
    e('sag', 'V', vr + ' V kaynak', '', vr, ir, 'yukari', 'asagi'),
  ];
  const A42 = (v3, i3, vx, ix, v1, v4, i4, v2, i2, k, ir) => [
    e('sol', 'kutu', 'Eleman 3', '3', v3, i3, 'yukari', 'yukari'),
    e('ust', 'I', ix + ' A kaynak', '', vx, ix, 'sag', 'sag', { ok: 'I_x = ' + ix + ' A' }),
    e('solO', 'kutu', 'Eleman 1', '1', v1, null, 'sol', 'sag'),
    e('orta', 'V', v4 + ' V kaynak', '', v4, i4, 'yukari', 'yukari'),
    e('sagO', 'kutu', 'Eleman 2', '2', v2, i2, 'sag', 'sag'),
    e('sag', 'cV', k + 'I_x kaynağı', '', k * ix, ir, 'yukari', 'asagi', { k, ix }),
  ];
  const SORU = {
    s41: { ad: 'Soru 4.1', el: A41(24, 3, 12, 1, 8, 2, 16, 1, 4, 1, 12, 2) },
    i41: { ad: 'İkiz 4.1', el: A41(30, 4, 18, 1, 10, 3, 20, 2, 8, 1, 12, 2) },
    s42: { ad: 'Soru 4.2', el: A42(10, 3, 6, 2, 6, 4, 8, 12, 9, 8, 11) },
    i42: { ad: 'İkiz 4.2', el: A42(12, 5, 6, 3, 8, 4, 6, 14, 8, 6, 11) },
  };
  const aktifMi = (x) => !D.artidanGirer(x.art, x.akim);
  function hesap(q) {
    let ak = 0;
    let pa = 0;
    let b = null;
    q.el.forEach((x) => {
      if (x.I == null) b = x;
      else if (aktifMi(x)) ak += x.V * x.I;
      else pa += x.V * x.I;
    });
    return { ak, pa, bil: b, Io: b ? (aktifMi(b) ? pa - ak : ak - pa) / b.V : null };
  }
  V.k1 = { SORU, aktifMi, hesap, coz1, TUR }; // tex/dogrula/konu01.py bunları okur

  const U = 45;
  const X0 = 52;
  const Y0 = 256;
  const px = (x, y) => [X0 + x * U, Y0 - y * U];
  const YER = { sol: [0, 1.95], orta: [4, 1.95], sag: [8, 1.95], ust: [4, 5], solO: [2.15, 3.2], sagO: [6.2, 3.2] };
  function devreCiz(q, st) {
    let o = D.tel([px(0, 0), px(0, 5), px(8, 5), px(8, 0), px(0, 0)]) + D.tel([px(0, 3.2), px(8, 3.2)]) + D.tel([px(4, 3.2), px(4, 0)]);
    [[0, 3.2], [4, 3.2], [8, 3.2], [4, 0]].forEach((p) => (o += D.dugum(...px(...p))));
    q.el.forEach((x, k) => {
      const [cx, cy] = px(...YER[x.yer]);
      const cls = 'dolu ' + (st.simdi === k ? 'simdi ' : '') + (st.bitti > k ? (aktifMi(x) ? 'ak' : 'pa') : '');
      const dik = ['sol', 'orta', 'sag'].includes(x.yer);
      if (st.simdi === k) o += `<circle class="dv-hale" cx="${cx}" cy="${cy}" r="32"/>`;
      o += x.tur === 'kutu' ? D.kutu(cx, cy, x.kisa, { dik, cls }) : D.kaynak(cx, cy, x.tur, x.tur === 'I' ? x.akim : x.art, { cls });
      const io = x.I == null ? 'I_o' + (st.Io != null ? ' = ' + say(st.Io) + ' A' : '') : x.ok || say(x.I) + ' A';
      const vt = x.k ? x.k + 'I_x' : x.V + ' V';
      if (dik) {
        const y2 = Y0 - 0.55 * U;
        const kutuV = x.tur === 'kutu' ? 22 : 27;
        o += D.ok(cx, y2, x.akim) + D.yazi(cx + (x.yer === 'sag' ? 12 : -12), y2, io, 'dv-akim', x.yer === 'sag' ? 'start' : 'end');
        if (x.yer === 'sag') o += D.yazi(cx + kutuV, cy, vt, '', 'start');
        else o += D.yazi(cx - kutuV, cy, vt, '', 'end');
        const ay = D.VEK[x.art][1];
        const sx = x.yer === 'sag' ? 13 : -13;
        o += D.yazi(cx + sx, cy + ay * 33, '+', 'dv-pol') + D.yazi(cx + sx, cy - ay * 33, '−', 'dv-pol');
      } else {
        const ax = D.VEK[x.art][0];
        const kx = 34;
        o += D.yazi(cx + ax * kx, cy + 15, '+', 'dv-pol') + D.yazi(cx - ax * kx, cy + 15, '−', 'dv-pol');
        o += D.yazi(cx, cy + (x.tur === 'I' ? 30 : 27), x.V + ' V');
        const ox = x.yer === 'ust' ? cx - 88 : cx - 60;
        o += D.ok(ox, cy, x.akim) + D.yazi(ox, cy - 17, io, 'dv-akim');
      }
    });
    return D.svg(464, 276, o, q.ad + ' devresi');
  }
  // Bir düğümden gelen/giden akımlar: her yerin iki ucu
  const UCLAR = { sol: ['T', 'L'], orta: ['T', 'M'], sag: ['T', 'R'], ust: ['L', 'R'], solO: ['L', 'M'], sagO: ['M', 'R'] };
  function kcl(q, d, Io) {
    const gir = [];
    const cik = [];
    q.el.forEach((x) => {
      const [a, b] = UCLAR[x.yer]; // a: alt/sol uç, b: üst/sağ uç
      const ileri = x.akim === 'yukari' || x.akim === 'sag';
      const I = x.I == null ? Io : x.I;
      if (a === d) (ileri ? cik : gir).push(I);
      if (b === d) (ileri ? gir : cik).push(I);
    });
    return { gir, cik };
  }
  V.k1.kcl = kcl;
  function kareler(q) {
    const h = hesap(q);
    const f = [];
    f.push({ bitti: 0, msg: `<b>${q.ad}.</b> ${h.bil ? 'Tellegen teoremiyle <i class="dv-i">I</i><sub>o</sub> akımını bulacağız.' : 'Tellegen teoreminin sağlandığını göstereceğiz.'} Altı eleman var, tabloda da altı satır var. İlerlemek için › düğmesine bas.` });
    q.el.forEach((x, k) => {
      const ak = aktifMi(x);
      const ad = D.html(x.ad);
      const it = x.I == null ? '<i class="dv-i">I</i><sub>o</sub>' : say(x.I) + ' A';
      f.push({
        bitti: k,
        simdi: k,
        msg:
          `<b>${ad}: önce sen karar ver.</b> ` +
          (x.k ? `Önce gerilimi: ${x.k}<i class="dv-i">I</i><sub>x</sub> = ${x.k} · ${x.ix} = <b>${x.V} V</b>. ` : '') +
          `Akım ${it}, yönü ${YON[x.akim]}. Artı uç ${{ yukari: 'üstte', asagi: 'altta', sol: 'solda', sag: 'sağda' }[x.art]}. Akım hangi uçtan giriyor?`,
      });
      f.push({
        bitti: k + 1,
        simdi: k,
        msg:
          `<b>${ad}: ${ak ? AK : PA}.</b> Akım ${UC[D.ters(x.akim)]} ${ak ? '−' : '+'} uçtan girip ${UC[x.akim]} ${ak ? '+' : '−'} uçtan çıkıyor. ` +
          (x.I == null ? `P = ${x.V} · <i class="dv-i">I</i><sub>o</sub>. Akım bilinmediği için harf olarak kalıyor.` : `P = ${x.V} · ${say(x.I)} = <b>${say(x.V * x.I)} W</b>.`) +
          (x.tur !== 'kutu' && !ak ? ' Kaynak olduğu hâlde güç çekiyor.' : '') +
          (x.tur === 'kutu' && ak ? ' Kaynak olarak çizilmemiş ama güç veriyor.' : '') +
          (x.k ? ` Kontrol akımı ${x.ix} A, kaynağın kendi akımı ${x.I} A: güçte kendi akımı kullanılır.` : ''),
      });
    });
    const n = q.el.length;
    if (h.bil) {
      const b = h.bil.V;
      f.push({ bitti: n, msg: `<b>Dengeyi yaz: pasif = aktif.</b> ${b}<i class="dv-i">I</i><sub>o</sub> + ${h.pa} = ${h.ak}. Bilinenleri bir tarafa topla: ${b}<i class="dv-i">I</i><sub>o</sub> = ${h.ak} − ${h.pa} = ${h.ak - h.pa}.` });
      f.push({ bitti: n, Io: h.Io, msg: `<b><i class="dv-i">I</i><sub>o</sub> = ${h.ak - h.pa} / ${b} = ${say(h.Io)} A.</b> Artı çıktı: gerçek yön şekildeki okla aynı. Çekilen toplam ${h.pa} + ${b * h.Io} = ${h.ak} W oldu ve denge tuttu.` });
    } else f.push({ bitti: n, msg: `<b>Denge tuttu.</b> Aktif taraf ${h.ak} W, pasif taraf ${q.el.filter((x) => !aktifMi(x)).map((x) => x.V * x.I).join(' + ')} = ${h.pa} W. Tellegen teoremi sağlandı.` });
    const d = (k) => {
      const z = kcl(q, k, h.Io);
      return `${z.gir.map((v) => say(v)).join(' + ')} = ${z.cik.map((v) => say(v)).join(' + ')}`;
    };
    f.push({ bitti: n, Io: h.Io, msg: `<b>KCL ile sağla:</b> her düğümde giren akım = çıkan akım. Sol düğüm: ${d('L')}. Orta düğüm: ${d('M')}. Sağ düğüm: ${d('R')}. Üçü de tutuyor.` });
    return f;
  }
  V.k1.kareler = kareler;
  V.reg.tellegenAdim = function (host) {
    const P = new V.Player(host, {
      views: Object.entries(SORU).map(([k, q]) => [k, q.ad]),
      stageClass: 'k1-sahne k1-tel',
      legend: [['cmp', 'şu an bakılan eleman'], ['done', 'aktif: güç verir'], ['del', 'pasif: güç çeker']],
      render(f, sure, P) {
        const q = SORU[P.view];
        const h = hesap(q);
        const sat = q.el
          .map((x, k) => {
            const ak = aktifMi(x);
            const b = f.bitti > k;
            const I = x.I == null ? (f.Io != null ? say(f.Io) : '<i class="dv-i">I</i><sub>o</sub>') : say(x.I);
            const p = x.I == null ? (f.Io != null ? say(x.V * f.Io) : x.V + '<i class="dv-i">I</i><sub>o</sub>') : say(x.V * x.I);
            return `<tr class="${f.simdi === k ? 'simdi' : ''}"><th scope="row">${D.html(x.ad)}</th><td>${b ? `${x.V} · ${I}` : ''}</td><td class="k1-ak">${b && ak ? p : ''}</td><td class="k1-pa">${b && !ak ? p : ''}</td></tr>`;
          })
          .join('');
        let ta = 0;
        let tp = 0;
        let bil = false;
        const par = { ak: '', pa: '' };
        const mx = h.ak;
        q.el.forEach((x, k) => {
          if (f.bitti <= k) return;
          const I = x.I == null ? f.Io : x.I;
          if (I == null) return void (bil = true);
          const p = x.V * I;
          if (aktifMi(x)) ta += p;
          else tp += p;
          par[aktifMi(x) ? 'ak' : 'pa'] += `<i class="${aktifMi(x) ? 'ak' : 'pa'}" style="width:${(100 * p) / mx}%"></i>`;
        });
        const bt = bil ? `${tp ? tp + ' + ' : ''}${h.bil.V}<i class="dv-i">I</i><sub>o</sub>` : tp;
        P.stage.innerHTML =
          `<div class="k1-tg"><div>${devreCiz(q, f)}</div><div><table class="k1-tb"><thead><tr><th scope="col">Eleman</th><th scope="col">V · I</th><th scope="col">Aktif (W)</th><th scope="col">Pasif (W)</th></tr></thead><tbody>${sat}</tbody>` +
          `<tfoot><tr><th scope="row">Toplam</th><td></td><td class="k1-ak">${ta}</td><td class="k1-pa">${bt}</td></tr></tfoot></table></div></div>` +
          `<div class="k1-cub"><div class="k1-cs"><span>Aktif</span><div class="k1-ct">${par.ak}</div></div><div class="k1-cs"><span>Pasif</span><div class="k1-ct">${par.pa}</div></div></div>`;
      },
    });
    P.card.classList.add('k1');
    P.msg.setAttribute('aria-live', 'polite');
    P.delay = function () {
      return 5500 / [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5, 8][this.speed]; // açıklama okunacak kadar beklesin
    };
    const eski = P.setView;
    P.setView = (k) => {
      eski(k);
      P.load(kareler(SORU[k]));
    };
    P.load(kareler(SORU.s41));
  };

  // ---------------------------------------------------------------- 6) DC ve AC
  V.reg.dcAc = function (host) {
    const c = kart(host, 'DC ve AC gerilimin zamanla değişimi');
    let tur = 'ac';
    let A = 12;
    let ac = 0;
    let t = 3;
    let sayac = 0;
    const T = 20;
    const f = (x) => (tur === 'dc' ? A : A * Math.sin((2 * Math.PI * x) / T + (ac * Math.PI) / 180));
    secim(c, 'Gerilim türü', [['dc', 'DC'], ['ac', 'AC']], 'ac', (k) => {
      tur = k;
      ka.el.hidden = k === 'dc';
      ciz();
    });
    const sahne = el('div', 'viz-stage k1-sahne');
    const acik = canli();
    const kay = el('div', 'k1-kaylar');
    const r = el('div', 'viz-row k1-sat');
    c.append(sahne, acik, kay, r);
    const kt = kaydir(kay, 'Zaman t', { min: 0, max: 40, step: 0.5, val: 3, yaz: (v) => say(v) + ' ms' }, (v) => {
      dur();
      t = v;
      ciz();
    });
    kaydir(kay, 'Tepe değeri a', { min: 2, max: 16, val: 12, yaz: (v) => say(v) + ' V' }, (v) => {
      A = v;
      ciz();
    });
    const ka = kaydir(kay, 'Açı b', { min: 0, max: 180, step: 15, val: 0, yaz: (v) => say(v) + '°' }, (v) => {
      ac = v;
      ciz();
    });
    const oy = dugme(r, 'Zamanı ilerlet', () => (sayac ? dur() : basla()), 'primary');
    // Hareket azaltma açıksa sürekli animasyon yerine tek tek adım
    if (D.azalt()) {
      oy.textContent = '1 ms ilerle';
      oy.onclick = () => {
        t = t >= 40 ? 0 : t + 1;
        kt.set(t);
        ciz();
      };
    }
    function dur() {
      clearInterval(sayac);
      sayac = 0;
      if (!D.azalt()) oy.textContent = 'Zamanı ilerlet';
      acik.setAttribute('aria-live', 'polite');
    }
    function basla() {
      if (t >= 40) t = 0;
      oy.textContent = 'Durdur';
      acik.setAttribute('aria-live', 'off');
      sayac = setInterval(() => {
        if (!c.isConnected || t >= 40) return dur();
        t = Math.min(40, t + 0.25);
        kt.set(t);
        ciz();
      }, 60);
    }
    function ciz() {
      const x = (z) => 44 + z * 6;
      const y = (v) => 110 - v * 5;
      const v = Math.abs(f(t)) < 1e-9 ? 0 : f(t);
      let o = `<path class="dv-iz" d="M44,${y(8)} H284 M44,${y(16)} H284 M44,${y(-8)} H284 M44,${y(-16)} H284"/>`;
      o += D.tel([[44, 22], [44, 198]], 'ince') + D.tel([[44, 110], [292, 110]], 'ince') + D.ok(292, 110, 'sag', 'soluk');
      [16, 8, 0, -8, -16].forEach((g) => (o += D.yazi(38, y(g), say(g), 'dv-k', 'end')));
      [10, 20, 30, 40].forEach((g) => (o += D.yazi(x(g), 208, String(g), 'dv-k')));
      o += D.yazi(44, 10, 'v (V)', 'dv-k') + D.yazi(300, 208, 'ms', 'dv-k', 'start');
      let p = '';
      for (let z = 0; z <= 40; z += 0.25) p += (z ? 'L' : 'M') + x(z).toFixed(1) + ',' + y(f(z)).toFixed(1);
      o += `<path class="dv-egri" d="${p}"/><path class="dv-imlec" d="M${x(t)},22 V198"/><circle class="dv-nok ${v < 0 ? 'pa' : 'ak'}" cx="${x(t)}" cy="${y(v)}" r="6"/>`;
      // yanda küçük devre: akımın o andaki yönü
      const K = [[336, 160], [336, 60], [414, 60], [414, 160], [336, 160]];
      o += D.tel(K) + D.yuk(v < 0 ? K.slice().reverse() : K, Math.abs(v) < 0.05 ? 0 : 6 + 5 * Math.abs(v));
      o += `<g class="dv-el dolu"><circle cx="336" cy="110" r="17"/>${tur === 'dc' ? '' : '<path class="dv-im" d="M326,110 q5,-10 10,0 t10,0" fill="none"/>'}</g>`;
      if (tur === 'dc') o += D.yazi(336, 103, '+', 'dv-pol') + D.yazi(336, 118, '−', 'dv-pol');
      o += D.kutu(414, 110, '', { dik: true, cls: 'dolu' });
      if (Math.abs(v) >= 0.05) o += D.ok(376, 60, v < 0 ? 'sol' : 'sag') + D.yazi(376, 40, 'akım', 'dv-akim');
      else o += D.yazi(376, 40, 'akım 0', 'dv-akim');
      sahne.innerHTML = D.svg(444, 220, o, `${tur === 'dc' ? 'DC' : 'AC'} gerilim grafiği, t = ${say(t)} ms anında ${say(v)} V`);
      acik.innerHTML =
        `<p class="k1-h">v(${say(t)} ms) = <b>${say(v)} V</b>${tur === 'ac' ? ` &nbsp; yazılışı: ${say(A)}∠${say(ac)}° V` : ''}</p><p>` +
        (tur === 'dc'
          ? `DC'de zamanı değiştirmek hiçbir şeyi değiştirmez: v(0) = v(5 ms) = v(${say(t)} ms) = ${say(A)} V. Akım hep aynı yöne akar.`
          : Math.abs(v) < 0.05
            ? 'Tam sıfır geçişindesin. Bu anda gerilim yok, akım da yok. Biraz sonra yön değişecek.'
            : v > 0
              ? 'Değer artı: akım, seçtiğimiz referans yönünde (saat yönünde) akıyor.'
              : 'Değer eksi: akım, referans yönünün <b>tersine</b> akıyor. Eksi işareti yalnız yönü anlatır.') +
        (tur === 'ac' ? ` Eğri her 20 ms'de bir aynen tekrar eder. ${ac ? `Açı ${say(ac)}° olduğu için eğri sıfırdan değil, ${say(f(0))} V'tan başlıyor.` : 'Açı 0° olduğu için eğri sıfırdan başlıyor.'}` : '') +
        '</p>';
    }
    ciz();
  };
})();

/* Konu 2 arayüzleri: ohmDogru, gucUcYol, ohmAntrenman, kisaAcik. Birim takımı: V, mA, kΩ, mW. */
(function () {
  'use strict';
  const V = window.BZV;
  const D = V.D;
  const el = V.el;
  const say = D.say;
  const { kart, kaydir, secim, dugme, canli } = D;
  const par = (x, b) => (x < 0 ? `(${say(x)}${b})` : say(x) + b); // eksi sayı parantezle
  const hiz = (I) => (I ? 10 + 9 * Math.min(12, Math.abs(I)) : 0); // akım (mA) → noktaların hızı

  // ---------------------------------------------------------------- 1) V–I doğrusu ve direncin kutupları
  V.reg.ohmDogru = function (host) {
    const c = kart(host, 'Ohm kanunu: V–I doğrusu ve direncin kutupları', 'k2');
    let I = 3;
    let R = 2;
    let eski = null; // önceki direncin doğrusu
    let not = '';
    const g = el('div', 'k1-iki');
    const sol = el('div', 'viz-stage k1-sahne');
    const sag = el('div', 'viz-stage k1-sahne');
    g.append(sol, sag);
    const kay = el('div', 'k1-kaylar');
    const ac = canli();
    const r = el('div', 'viz-row k1-sat');
    c.append(g, kay, r, ac);
    const kI = kaydir(kay, 'Akım I', { min: -6, max: 6, step: 0.5, val: I, yaz: (v) => say(v) + ' mA' }, (v) => {
      I = v;
      not = '';
      ciz();
    });
    const kR = kaydir(kay, 'Direnç R', { min: 1, max: 5, step: 0.5, val: R, yaz: (v) => say(v) + ' kΩ' }, (v) => {
      R = v;
      eski = null;
      not = '';
      ciz();
    });
    dugme(r, 'Akımı ters çevir', () => {
      I = -I;
      kI.set(I);
      not = I ? 'Akım ters döndü, <b>kutuplar da onunla birlikte döndü</b>. Akım yine + uçtan giriyor. Güç hiç değişmedi, çünkü I²’de eksi kaybolur.' : 'Akım 0 iken yön yok. Önce akımı değiştir.';
      ciz();
    }, 'primary-soft');
    dugme(r, 'Direnci iki katına çıkar', () => {
      if (R * 2 > 5) {
        not = 'Direnç kaydırıcısı en çok 5 kΩ. Önce direnci 2,5 kΩ ya da altına indir.';
        return ciz();
      }
      eski = R;
      R *= 2;
      kR.set(R);
      not = `Direnç ${say(eski)} kΩ’dan ${say(R)} kΩ’a çıktı (kesikli çizgi eski doğru). Doğru <b>dikleşti</b>: aynı akım için iki kat gerilim gerekiyor.`;
      ciz();
    }, 'primary-soft');
    function ciz() {
      const U = R * I;
      const P = U * I;
      // direnç: ok hep aşağı çizilir, değeri eksi olabilir
      const cx = 145;
      const cy = 125;
      let o = D.tel([[cx, 14], [cx, 236]]) + D.yuk(I < 0 ? [[cx, 236], [cx, 14]] : [[cx, 14], [cx, 236]], hiz(I));
      o += D.direnc(cx, cy, { dik: true, cls: I ? 'pa' : '' });
      o += D.ok(cx, 46, 'asagi') + D.yazi(cx + 16, 46, 'I = ' + say(I) + ' mA', 'dv-akim', 'start');
      if (I) {
        const ust = I > 0;
        o += D.yazi(cx - 24, cy - 36, ust ? '+' : '−', 'dv-pol') + D.yazi(cx - 24, cy + 36, ust ? '−' : '+', 'dv-pol');
      }
      o += D.yazi(cx - 24, cy, say(Math.abs(U)) + ' V', '', 'end') + D.yazi(cx + 24, cy, 'R = ' + say(R) + ' kΩ', '', 'start');
      sol.innerHTML = D.svg(310, 250, o, `Direnç ${say(R)} kΩ, akım ${say(I)} mA, + uç ${I > 0 ? 'üstte' : I < 0 ? 'altta' : 'yok'}`);
      // grafik: I −6..6 mA, V −30..30 V
      const x = (i) => 170 + i * 22;
      const y = (v) => 125 - v * 3.5;
      let q = `<rect class="k2-bolge" x="170" y="20" width="132" height="105"/><rect class="k2-bolge" x="38" y="125" width="132" height="105"/>`;
      q += `<rect class="k2-yasak" x="38" y="20" width="132" height="105"/><rect class="k2-yasak" x="170" y="125" width="132" height="105"/>`;
      q += D.tel([[30, 125], [308, 125]], 'ince') + D.tel([[170, 236], [170, 14]], 'ince') + D.ok(310, 125, 'sag', 'soluk') + D.ok(170, 12, 'yukari', 'soluk');
      [-6, -4, -2, 2, 4, 6].forEach((k) => (q += D.yazi(x(k), k < 0 ? 112 : 138, say(k), 'dv-k')));
      [-30, -20, -10, 10, 20, 30].forEach((k) => (q += D.yazi(k < 0 ? 177 : 164, y(k), say(k), 'dv-k', k < 0 ? 'start' : 'end')));
      q += D.yazi(180, 8, 'V (V)', 'dv-k', 'start') + D.yazi(334, 112, 'I (mA)', 'dv-k', 'end');
      q += D.yazi(66, 34, 'P < 0', 'dv-k') + D.yazi(270, 218, 'P < 0', 'dv-k') + D.yazi(70, 218, 'P > 0', 'dv-k');
      q += D.yazi(276, 34, 'P > 0', 'dv-k');
      if (eski) q += `<path class="k2-eski" d="M${x(-6)},${y(-6 * eski)} L${x(6)},${y(6 * eski)}"/>`;
      q += `<path class="dv-egri" d="M${x(-6)},${y(-6 * R)} L${x(6)},${y(6 * R)}"/>`;
      q += `<path class="dv-imlec" d="M${x(I)},125 V${y(U)} H170" fill="none"/><circle class="dv-nok pa" cx="${x(I)}" cy="${y(U)}" r="6.5"/>`;
      sag.innerHTML = D.svg(340, 250, q, `V–I doğrusu, eğim ${say(R)} kΩ, nokta ${say(I)} mA ve ${say(U)} V`);
      ac.innerHTML =
        `<p class="k1-h">V = R · I = ${say(R)} kΩ · ${par(I, ' mA')} = <b>${say(U)} V</b> &nbsp;&nbsp; P = V · I = ${par(U, '')} · ${par(I, '')} = <b>${say(P)} mW</b></p><p>` +
        (!I
          ? 'Akım yokken gerilim de yok: doğru, başlangıç noktasından geçer. Güç de 0.'
          : I > 0
            ? 'Akım okla aynı yönde, dirence üstten giriyor. Bu yüzden <b>+ uç üstte</b>. Nokta sağ üst bölgede: V de I da artı, çarpımları artı.'
            : 'Akım eksi: gerçekte okun tersine, <b>alttan</b> giriyor. Bu yüzden + uç artık <b>altta</b>. Nokta sol alt bölgede: V de I da eksi, çarpımları yine artı.') +
        ` Doğrunun eğimi ${say(R)} V/mA = ${say(R)} kΩ. Bu doğru, P < 0 yazan bölgelere hiç girmez: direnç güç veremez.</p>` +
        (not ? `<p class="k1-not">${not}</p>` : '');
    }
    ciz();
  };

  // ---------------------------------------------------------------- 2) gücün üç yolu; sabit V ve sabit I
  // [ad, kaynak türü, kaynak değeri, R (kΩ), sorudaki verilenler]
  const HAZIR = [
    ['Soru 2.1', 'V', 12, 2],
    ['Soru 2.2', 'V', 10, 20],
    ['İkiz 2.2', 'V', 8, 4],
    ['Soru 2.3', 'I', 4, 5],
    ['Soru 2.4', 'V', 6, 10],
    ['İkiz 2.4', 'V', 12, 10],
  ];
  const guc = (tur, k, R) => {
    const U = tur === 'V' ? k : k * R;
    const I = tur === 'V' ? k / R : k;
    return { V: U, I, R, G: 1 / R, vi: U * I, i2r: I * I * R, v2r: (U * U) / R };
  };
  V.reg.gucUcYol = function (host) {
    const c = kart(host, 'Dirençte gücün üç yoldan hesabı', 'k2');
    let tur = 'V';
    const k = { V: 12, I: 4 };
    let R = 2;
    let not = '';
    let once = null;
    const sec = secim(c, 'Kaynak türü', [['V', 'Gerilim kaynağı (V sabit)'], ['I', 'Akım kaynağı (I sabit)']], 'V', (t) => {
      tur = t;
      not = '';
      once = null;
      ciz();
    });
    const g = el('div', 'k1-iki');
    const sol = el('div', 'viz-stage k1-sahne');
    const sag = canli();
    g.append(sol, sag);
    const cub = el('div', 'k1-cub');
    const kay = el('div', 'k1-kaylar');
    const r = el('div', 'viz-row k1-sat');
    const r2 = el('div', 'viz-row k1-sat');
    c.append(g, cub, kay, r, r2);
    const deg = () => {
      not = '';
      once = null;
      ciz();
    };
    const kV = kaydir(kay, 'Kaynak gerilimi', { min: 1, max: 24, val: k.V, yaz: (v) => say(v) + ' V' }, (v) => ((k.V = v), deg()));
    const kI = kaydir(kay, 'Kaynak akımı', { min: 0.5, max: 10, step: 0.5, val: k.I, yaz: (v) => say(v) + ' mA' }, (v) => ((k.I = v), deg()));
    const kR = kaydir(kay, 'Direnç R', { min: 1, max: 20, val: R, yaz: (v) => say(v) + ' kΩ' }, (v) => ((R = v), deg()));
    dugme(r, 'R’yi iki katına çıkar', () => {
      if (R * 2 > 20) not = 'Direnç kaydırıcısı en çok 20 kΩ. Önce direnci küçült.';
      else {
        once = guc(tur, k[tur], R).vi;
        R *= 2;
        kR.set(R);
        not = tur === 'V'
          ? 'Gerilim sabit: kaynak V’yi değiştirmiyor. R iki katına çıkınca akım yarıya indi, <b>güç yarıya indi</b> (P = V²/R).'
          : 'Akım sabit: kaynak I’yı değiştirmiyor. R iki katına çıkınca gerilim iki katına çıktı, <b>güç iki katına çıktı</b> (P = I²R).';
      }
      ciz();
    }, 'primary-soft');
    dugme(r, 'Kaynağı iki katına çıkar', () => {
      const mx = { V: 24, I: 10 }[tur];
      if (k[tur] * 2 > mx) not = `Kaynak kaydırıcısı en çok ${mx} ${tur === 'V' ? 'V' : 'mA'}. Önce kaynağı küçült.`;
      else {
        once = guc(tur, k[tur], R).vi;
        k[tur] *= 2;
        (tur === 'V' ? kV : kI).set(k[tur]);
        not = 'Kaynak iki katına çıktı. Hem gerilim hem akım iki katına çıktığı için güç 2 · 2 = <b>4 katına</b> çıktı.';
      }
      ciz();
    }, 'primary-soft');
    r2.append(el('span', 'viz-lbl', 'Hazır:'));
    HAZIR.forEach(([ad, t, d, rr]) =>
      dugme(r2, ad, () => {
        tur = t;
        k[t] = d;
        R = rr;
        sec(t);
        (t === 'V' ? kV : kI).set(d);
        kR.set(rr);
        deg();
      })
    );
    function ciz() {
      const s = guc(tur, k[tur], R);
      kV.el.hidden = tur !== 'V';
      kI.el.hidden = tur !== 'I';
      const H = [[70, 190], [70, 40], [250, 40], [250, 190], [70, 190]];
      let o = D.tel(H) + D.yuk(H, hiz(s.I));
      o += D.kaynak(70, 115, tur, 'yukari', { cls: 'dolu ak' }) + D.yazi(44, 115, tur === 'V' ? say(s.V) + ' V' : say(s.I) + ' mA', '', 'end');
      o += D.direnc(250, 115, { dik: true, cls: 'pa' }) + D.yazi(270, 115, say(R) + ' kΩ', '', 'start');
      o += D.yazi(232, 80, '+', 'dv-pol') + D.yazi(232, 150, '−', 'dv-pol') + D.yazi(232, 115, say(s.V, 2) + ' V', '', 'end');
      o += D.ok(160, 40, 'sag') + D.yazi(160, 20, 'I = ' + say(s.I, 2) + ' mA', 'dv-akim');
      sol.innerHTML = D.svg(330, 210, o, `${tur === 'V' ? 'Gerilim' : 'Akım'} kaynağı ve ${say(R)} kΩ direnç, akım ${say(s.I, 2)} mA, gerilim ${say(s.V, 2)} V`);
      const sat = (f, h, kolay) => `<tr${kolay ? ' class="kolay"' : ''}><th scope="row">${f}${kolay ? '<span class="rozet">en kısa</span>' : ''}</th><td>${h}</td><td>${say(s.vi, 2)} mW</td></tr>`;
      const yv = say(s.V, 3);
      const yi = say(s.I, 3);
      sag.innerHTML =
        `<p class="k1-h">${tur === 'V' ? `I = V/R = ${yv}/${say(R)} = <b>${yi} mA</b>` : `V = R · I = ${say(R)} · ${yi} = <b>${yv} V</b>`}</p>` +
        `<table class="k2-tb"><tbody>${sat('V · I', `${yv} · ${yi}`)}${sat('I²R', `${yi}² · ${say(R)}`, tur === 'I')}${sat('V²/R', `${yv}² / ${say(R)}`, tur === 'V')}</tbody></table>` +
        `<p class="k1-kck">${tur === 'V' ? 'V ve R zaten belli: V²/R ile akımı bulmadan güce ulaşırsın.' : 'I ve R zaten belli: I²R ile gerilimi bulmadan güce ulaşırsın.'} G = 1/R = ${say(1000 / R, 1)} µS.${Math.abs(+s.I.toFixed(3) - s.I) > 1e-9 ? ' Akım yuvarlanarak yazıldı.' : ''}</p>` +
        (not ? `<p class="k1-not">${not}</p>` : '');
      const mx = Math.max(s.vi, once || 0, 1);
      const cs = (ad, p, cls) => `<div class="k1-cs"><span>${ad}</span><div class="k1-ct"><i class="${cls}" style="width:${(100 * p) / mx}%"></i></div><b>${say(p, 2)} mW</b></div>`;
      cub.innerHTML = once == null
        ? cs('Verilen', s.vi, 'ak') + cs('Çekilen', s.vi, 'pa')
        : cs('Önce', once, 'pa2') + cs('Şimdi', s.vi, 'pa');
    }
    ciz();
  };

  // ---------------------------------------------------------------- 3) birim ve formül antrenmanı
  // Her tip: { ver: SI değerleri, iste, dogru: [SI değer, yazı], yanlis: [[yazı, neden]...], soru, yol }
  const S = (x, b) => say(x, 3) + ' ' + b;
  const TIP = {
    V_IR: [[[2, 3], [3, 4], [4, 5], [0.5, 8], [6, 2], [1.5, 4]], (I, R) => ({
      soru: `I = ${S(I, 'mA')}, R = ${S(R, 'kΩ')}. V = ?`, ver: { I: I / 1e3, R: R * 1e3 }, iste: 'V', d: [I * R, S(I * R, 'V')],
      yanlis: [[S(I * R, 'mV'), 'Kiloyu unuttun. Mili ile kilo birbirini götürür: mA · kΩ = V.'], [S(I * R, 'kV'), 'Miliyi unuttun. Mili ile kilo birbirini götürür: mA · kΩ = V.'], [S(I / R, 'V'), 'Böldün. Gerilim, akım ile direncin <b>çarpımıdır</b>.']],
      yol: `V = R · I = ${S(R, 'kΩ')} · ${S(I, 'mA')} = ${S(I * R, 'V')}` })],
    I_VR: [[[12, 2], [12, 4], [10, 20], [9, 3], [6, 10], [24, 8]], (U, R) => ({
      soru: `V = ${S(U, 'V')}, R = ${S(R, 'kΩ')}. I = ?`, ver: { V: U, R: R * 1e3 }, iste: 'I', d: [U / R / 1e3, S(U / R, 'mA')],
      yanlis: [[S(U / R, 'A'), 'Kiloyu unuttun. V bölü kΩ, amper değil <b>miliamper</b> verir.'], [S(U * R, 'mA'), 'Çarptın. Akım, gerilimin dirence <b>bölümüdür</b>.'], [S(R / U, 'mA'), 'Ters böldün: R/V. Doğrusu V/R.']],
      yol: `I = V/R = ${S(U, 'V')} / ${S(R, 'kΩ')} = ${S(U / R, 'mA')}` })],
    R_VI: [[[12, 3], [20, 4], [6, 0.5], [18, 6], [5, 2]], (U, I) => ({
      soru: `V = ${S(U, 'V')}, I = ${S(I, 'mA')}. R = ?`, ver: { V: U, I: I / 1e3 }, iste: 'R', d: [(U / I) * 1e3, S(U / I, 'kΩ')],
      yanlis: [[S(U / I, 'Ω'), 'Miliyi unuttun. V bölü mA, ohm değil <b>kiloohm</b> verir.'], [S(U * I, 'kΩ'), 'Çarptın. V · I güçtür, direnç değildir.'], [S(I / U, 'kΩ'), 'Ters böldün: I/V iletkenliktir. Doğrusu V/I.']],
      yol: `R = V/I = ${S(U, 'V')} / ${S(I, 'mA')} = ${S(U / I, 'kΩ')}` })],
    P_IR: [[[4, 5], [3, 2], [2, 6], [6, 2], [5, 4]], (I, R) => ({
      soru: `I = ${S(I, 'mA')}, R = ${S(R, 'kΩ')}. P = ?`, ver: { I: I / 1e3, R: R * 1e3 }, iste: 'P', d: [(I * I * R) / 1e3, S(I * I * R, 'mW')],
      yanlis: [[S(I * R, 'mW'), 'Akımın karesini almadın. I · R gerilimdir, güç değil.'], [S(I * I * R, 'W'), 'Birim: mA² · kΩ = 10⁻⁶ · 10³ = 10⁻³, yani <b>mW</b>.'], [S(I * I * R * R, 'mW'), 'Direncin de karesini aldın. Yalnız akımın karesi alınır.']],
      yol: `P = I²R = ${say(I)}² · ${say(R)} = ${S(I * I * R, 'mW')}` })],
    P_VR: [[[12, 2], [6, 10], [10, 20], [8, 4], [12, 3]], (U, R) => ({
      soru: `V = ${S(U, 'V')}, R = ${S(R, 'kΩ')}. P = ?`, ver: { V: U, R: R * 1e3 }, iste: 'P', d: [(U * U) / R / 1e3, S((U * U) / R, 'mW')],
      yanlis: [[S(U / R, 'mW'), 'Gerilimin karesini almadın. V/R akımdır, güç değil.'], [S((U * U) / R, 'W'), 'Kiloyu unuttun. V² bölü kΩ, <b>mW</b> verir.'], [S(U * U * R, 'mW'), 'Dirençle çarptın. V² dirence <b>bölünür</b>.']],
      yol: `P = V²/R = ${say(U)}² / ${say(R)} = ${S((U * U) / R, 'mW')}` })],
    V_PR: [[[3.6, 10], [14.4, 10], [45, 5], [72, 2], [16, 4]], (P, R) => ({
      soru: `P = ${S(P, 'mW')}, R = ${S(R, 'kΩ')}. V = ?`, ver: { P: P / 1e3, R: R * 1e3 }, iste: 'V', d: [Math.sqrt(P * R), S(Math.sqrt(P * R), 'V')],
      yanlis: [[S(P * R, 'V'), 'Karekökü unuttun. P · R, gerilimin <b>karesidir</b>.'], [say(Math.sqrt(P / R), 2) + ' V', 'P/R’nin karekökünü aldın. O, mA cinsinden <b>akımdır</b>.'], [say(Math.sqrt((P * R) / 1e3), 2) + ' V', 'Takımı bozdun: gücü W yaptın ama direnci kΩ bıraktın.']],
      yol: `V² = P · R = ${say(P)} · ${say(R)} = ${say(P * R)}, V = √${say(P * R)} = ${S(Math.sqrt(P * R), 'V')}` })],
    I_PR: [[[3.6, 10], [14.4, 10], [45, 5], [72, 2], [16, 4]], (P, R) => ({
      soru: `P = ${S(P, 'mW')}, R = ${S(R, 'kΩ')}. I = ?`, ver: { P: P / 1e3, R: R * 1e3 }, iste: 'I', d: [Math.sqrt(P / R) / 1e3, S(Math.sqrt(P / R), 'mA')],
      yanlis: [[S(P / R, 'mA'), 'Karekökü unuttun. P/R, akımın <b>karesidir</b>.'], [S(Math.sqrt(P * R), 'mA'), 'P · R’nin karekökünü aldın. O, volt cinsinden <b>gerilimdir</b>.'], [S(Math.sqrt(P / R), 'A'), 'Birim: mW bölü kΩ = mA². Karekökü <b>mA</b> olur.']],
      yol: `I² = P/R = ${say(P)}/${say(R)} = ${say(P / R)}, I = √${say(P / R)} = ${S(Math.sqrt(P / R), 'mA')}` })],
    R_PI: [[[80, 4], [18, 3], [12, 2], [72, 6], [100, 5]], (P, I) => ({
      soru: `P = ${S(P, 'mW')}, I = ${S(I, 'mA')}. R = ?`, ver: { P: P / 1e3, I: I / 1e3 }, iste: 'R', d: [(P / I / I) * 1e3, S(P / I / I, 'kΩ')],
      yanlis: [[S(P / I, 'kΩ'), 'Akımın karesini almadın. P/I gerilimdir (volt).'], [S(P / I / I, 'Ω'), 'Birim: mW bölü mA² = 10⁻³/10⁻⁶ = 10³, yani <b>kΩ</b>.'], [S(P * I * I, 'kΩ'), 'Çarptın. R = P/I², yani <b>bölünür</b>.']],
      yol: `R = P/I² = ${say(P)}/${say(I)}² = ${say(P)}/${say(I * I)} = ${S(P / I / I, 'kΩ')}` })],
    V_IG: [[[0.5, 50], [2, 250], [3, 500], [4, 200], [0.6, 100]], (I, G) => ({
      soru: `I = ${S(I, 'mA')}, G = ${S(G, 'µS')}. V = ?`, ver: { I: I / 1e3, G: G / 1e6 }, iste: 'V', d: [(I / G) * 1e3, S((I * 1e3) / G, 'V')],
      yanlis: [[S(I * G, 'V'), 'Çarptın. G direnç değil iletkenliktir: V = I/G.'], [S(I / G, 'V'), 'Önekleri yok saydın. mA bölü µS, 10⁻³/10⁻⁶ = 10³ getirir.'], [S(1e3 / G, 'V'), 'Bu sayı kΩ cinsinden dirençtir (R = 1/G). Bir de akımla çarp.']],
      yol: `R = 1000/${say(G)} = ${S(1e3 / G, 'kΩ')}, V = ${S(I, 'mA')} · ${S(1e3 / G, 'kΩ')} = ${S((I * 1e3) / G, 'V')}` })],
    R_G: [[[50], [250], [500], [200], [100], [40]], (G) => ({
      soru: `G = ${S(G, 'µS')}. R = ?`, ver: { G: G / 1e6 }, iste: 'R', d: [1e6 / G, S(1e3 / G, 'kΩ')],
      yanlis: [[S(G, 'kΩ'), 'G’yi direnç sandın. S iletkenlik birimidir, tersini al.'], [S(1 / G, 'kΩ'), `1/${say(G)} doğru sayı, birimi yanlış: 1/µS = <b>MΩ</b>. kΩ için 1000 ile çarp.`], [S(1e3 / G, 'MΩ'), '1000 ile çarptıysan birim artık MΩ değil <b>kΩ</b>’dur. İki çevirmeyi birden yapma.']],
      yol: `R = 1/G = 1/(${say(G)} · 10⁻⁶) = 1000/${say(G)} kΩ = ${S(1e3 / G, 'kΩ')}` })],
  };
  V.reg.ohmAntrenman = function (host) {
    const c = kart(host, 'Birim ve formül antrenmanı', 'k2 k2-ant');
    c.tabIndex = 0;
    const ust = el('div', 'k1-bas', '<span class="k1-puan">Doğru şıkkı seç. Kutu seçiliyken 1–4 tuşları da çalışır.</span><b class="k1-puan"></b>');
    const puan = ust.querySelector('b');
    const soru = el('p', 'k2-soru');
    soru.setAttribute('aria-live', 'polite');
    const sik = el('div', 'k2-sik');
    const ac = canli();
    const r = el('div', 'viz-row k1-sat');
    c.append(ust, soru, sik, ac, r);
    const ad = Object.keys(TIP);
    let sira = [];
    let q;
    let bitti;
    let dogru = 0;
    let top = 0;
    const kar = (a) => {
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    };
    const bS = dugme(r, 'Sıradaki', yeni, 'primary');
    function yeni() {
      if (!sira.length) sira = kar(ad.slice()); // on tip bitmeden tekrar etmez
      const [liste, f] = TIP[sira.pop()];
      q = f(...liste[Math.floor(Math.random() * liste.length)]);
      bitti = false;
      bS.disabled = true;
      soru.innerHTML = D.html(q.soru);
      sik.innerHTML = '';
      kar([[q.d[1], null], ...q.yanlis]).forEach(([t, neden], i) => {
        const b = dugme(sik, `${i + 1}) ${t}`, () => cevap(b, neden));
        b.dataset.d = neden ? '' : '1';
      });
      ac.innerHTML = '<p>Önce verilen iki büyüklüğü ve birimlerini tanı. Sonra isteneni yalnız bırakan formülü seç.</p>';
    }
    function cevap(b, neden) {
      if (bitti) return;
      bitti = true;
      top++;
      if (!neden) dogru++;
      b.classList.add(neden ? 'yanlis' : 'dogru');
      sik.querySelector('[data-d="1"]').classList.add('dogru');
      sik.querySelectorAll('button').forEach((x) => (x.disabled = true));
      ac.innerHTML = `<p class="k1-hukum ${neden ? 'pa' : 'ak'}">${neden ? 'Yanlış' : 'Doğru'}</p>` + (neden ? `<p>${neden}</p>` : '') + `<p class="k1-h">${q.yol}</p>`;
      puan.textContent = `Doğru: ${dogru} / ${top}`;
      bS.disabled = false;
      bS.focus({ preventScroll: true });
    }
    c.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !/^[1-4]$/.test(e.key) || bitti) return;
      sik.children[+e.key - 1].click();
      e.preventDefault();
    });
    yeni();
  };

  // ---------------------------------------------------------------- 4) R: 0'dan sonsuza
  const RL = [0, 0.01, 0.1, 0.5, 1, 2, 5, 10, 50, 100, 1000, Infinity]; // kΩ
  // SI değerleri; ideal kaynağın tanımsız ucunda olmaz = true
  const uc = (tur, R) => {
    const k = R * 1e3;
    if (tur === 'V') return R === 0 ? { olmaz: true, R: 0, G: Infinity } : { V: 12, I: 12 / k, R: k, G: 1 / k, P: 144 / k };
    return R === Infinity ? { olmaz: true, R: k, G: 0 } : { V: 4e-3 * k, I: 4e-3, R: k, G: 1 / k, P: 16e-6 * k };
  };
  V.reg.kisaAcik = function (host) {
    const c = kart(host, 'Direnci sıfırdan sonsuza değiştir', 'k2');
    let tur = 'I';
    let n = 5;
    secim(c, 'Kaynak türü', [['I', '4 mA akım kaynağı'], ['V', '12 V gerilim kaynağı']], 'I', (t) => {
      tur = t;
      ciz();
    });
    const g = el('div', 'k1-iki');
    const sol = el('div', 'viz-stage k1-sahne');
    const sag = canli();
    g.append(sol, sag);
    const buy = el('div', 'k2-buy');
    const kay = el('div', 'k1-kaylar tek');
    const r = el('div', 'viz-row k1-sat');
    c.append(g, buy, kay, r);
    const rYaz = (x) => (x === 0 ? '0 (kısa devre)' : x === Infinity ? '∞ (açık devre)' : D.onek(x * 1e3, 'Ω'));
    const git = (i) => {
      n = i;
      kR.set(i);
      ciz();
    };
    const kR = kaydir(kay, 'Direnç R', { min: 0, max: RL.length - 1, val: n, yaz: (i) => rYaz(RL[i]) }, (i) => {
      n = i;
      ciz();
    });
    dugme(r, 'Kısa devre yap (R = 0)', () => git(0), 'primary-soft');
    dugme(r, 'Açık devre yap (R = ∞)', () => git(RL.length - 1), 'primary-soft');
    dugme(r, 'Ortaya dön (2 kΩ)', () => git(5));
    function ciz() {
      const R = RL[n];
      const s = uc(tur, R);
      const kisa = R === 0;
      const acik = R === Infinity;
      const Hs = [[70, 190], [70, 40], [250, 40], [250, 190], [70, 190]];
      let o = acik ? D.tel([[250, 82], [250, 40], [70, 40], [70, 190], [250, 190], [250, 148]]) : D.tel(Hs);
      if (!acik && !s.olmaz) o += D.yuk(Hs, 10 + 16 * Math.max(0, Math.min(6, 4 + Math.log10(s.I * 2))));
      o += D.kaynak(70, 115, tur, 'yukari', { cls: 'dolu' + (s.olmaz ? '' : s.P ? ' ak' : '') }) + D.yazi(44, 115, tur === 'V' ? '12 V' : '4 mA', '', 'end');
      if (kisa) o += '<path class="k2-tel" d="M250,40 V190"/>' + D.yazi(262, 115, 'düz tel', '', 'start');
      else if (acik) o += '<circle class="k2-uc" cx="250" cy="84" r="4"/><circle class="k2-uc" cx="250" cy="146" r="4"/>' + D.yazi(262, 115, 'kopuk', '', 'start');
      else o += D.direnc(250, 115, { dik: true, cls: 'pa' }) + D.yazi(270, 115, D.onek(R * 1e3, 'Ω'), '', 'start');
      const v = s.olmaz ? '?' : D.onek(s.V, 'V');
      if (!kisa && !s.olmaz) o += D.yazi(232, 82, '+', 'dv-pol') + D.yazi(232, 148, '−', 'dv-pol');
      o += D.yazi(232, 115, s.olmaz ? 'V = ?' : 'V = ' + v, '', 'end');
      if (!acik && !s.olmaz) o += D.ok(160, 40, 'sag');
      o += D.yazi(160, 20, s.olmaz ? 'I = ?' : 'I = ' + D.onek(s.I, 'A'), 'dv-akim');
      sol.innerHTML = D.svg(340, 210, o, `${tur === 'V' ? '12 V gerilim' : '4 mA akım'} kaynağı, direnç ${rYaz(R)}`);
      const h = (ad, x, b, yok) => `<div class="${yok ? 'olmaz' : x === 0 ? 'sifir' : ''}"><span>${ad}</span><b>${yok ? 'olmaz' : D.onek(x, b)}</b></div>`;
      buy.innerHTML = h('Gerilim V', s.V, 'V', s.olmaz) + h('Akım I', s.I, 'A', s.olmaz) + h('Direnç R', s.R, 'Ω') + h('İletkenlik G', s.G, 'S') + h('Güç P', s.P, 'W', s.olmaz);
      let b;
      let t;
      if (s.olmaz && tur === 'V') {
        b = 'İdeal kaynak kısa devre edilemez';
        t = 'Kaynak uçlarında 12 V tutmak istiyor, düz tel ise 0 V istiyor. Aynı iki noktada ikisi birden olamaz. Direnci 10 Ω’a çek: akım 1,2 A’e fırlıyor. R küçüldükçe akım sınırsız büyür. Gerçekte sigorta atar.';
      } else if (s.olmaz) {
        b = 'İdeal akım kaynağı açık bırakılamaz';
        t = 'Kaynak 4 mA geçirmek istiyor, ama yol kopuk. Akımın gideceği yer yok. Direnci 1 MΩ’a çek: aynı 4 mA için 4 kV gerekiyor. R büyüdükçe gerilim sınırsız büyür.';
      } else if (kisa) {
        b = 'Kısa devre: gerilim sıfır';
        t = 'V = R · I = 0 · 4 mA = <b>0 V</b>. Akım sıfır değil: telden 4 mA geçiyor. Bu değeri tel değil, kaynak belirliyor. Güç P = V · I = 0 · 4 = 0, düz tel güç harcamaz.';
      } else if (acik) {
        b = 'Açık devre: akım sıfır';
        t = 'I = V/R = 12/∞ = <b>0 A</b>. Gerilim sıfır değil: kopuk uçlar arasında kaynağın 12 V’u duruyor. Güç P = V · I = 12 · 0 = 0. Bu kol devreden silinebilir.';
      } else if (tur === 'V') {
        b = R < 0.5 ? 'Kısa devreye yaklaşıyorsun' : R > 20 ? 'Açık devreye yaklaşıyorsun' : 'Gerilim sabit, akımı R belirliyor';
        t = `I = V/R = 12 V / ${D.onek(R * 1e3, 'Ω')} = <b>${D.onek(s.I, 'A')}</b>. Gerilim hep 12 V. R ${R < 0.5 ? 'küçüldükçe akım çok büyüyor' : R > 20 ? 'büyüdükçe akım sıfıra yaklaşıyor' : 'artarsa akım azalır, azalırsa akım artar'}.`;
      } else {
        b = R < 0.5 ? 'Kısa devreye yaklaşıyorsun' : R > 20 ? 'Açık devreye yaklaşıyorsun' : 'Akım sabit, gerilimi R belirliyor';
        t = `V = R · I = ${D.onek(R * 1e3, 'Ω')} · 4 mA = <b>${D.onek(s.V, 'V')}</b>. Akım hep 4 mA. R ${R < 0.5 ? 'küçüldükçe gerilim sıfıra yaklaşıyor' : R > 20 ? 'büyüdükçe gerilim çok büyüyor' : 'artarsa gerilim artar, azalırsa gerilim azalır'}.`;
      }
      sag.innerHTML = `<p class="k1-hukum ${s.olmaz ? 'pa' : ''}">${b}</p><p>${t}</p>`;
    }
    ciz();
  };

  V.k2 = { TIP, HAZIR, guc, uc, RL }; // tex/dogrula/konu02.py bunları okur
})();

/* Konu 3 arayüzleri: dalDalKur, topoloji, kclYon, kvlDolas, denklemSec */
(function () {
  'use strict';
  const V = window.BZV;
  const D = V.D;
  const el = V.el;
  const say = D.say;
  const { kart, kaydir, secim, dugme, canli } = D;
  const par = (x) => (x < 0 ? `(${say(x)})` : say(x)); // eksi sayı parantezle
  const M = (h) => `<i class="k3-m">${h}</i>`; // tek harfli büyüklük; l harfi 1 ile karışmasın
  const FOR = `${M('l')} + ${M('n')} − 1`;
  const nok = (p) => p.map((q) => q.join(',')).join(' ');
  const boya = (p, k) => `<polyline class="k3-boya ${k}" points="${nok(p)}"/>`;
  // Eleman çizimi: tip R | V | I | cV | kutu
  const ciz1 = (e, cls) =>
    e.tip === 'R'
      ? (e.don ? `<g transform="rotate(${e.don} ${e.x} ${e.y})">` : '<g>') + D.direnc(e.x, e.y, { dik: e.dik, cls }) + '</g>'
      : e.tip === 'kutu'
        ? D.kutu(e.x, e.y, e.kisa || '', { dik: e.dik, cls: 'dolu ' + (cls || '') })
        : D.kaynak(e.x, e.y, e.tip, e.yon, { cls: 'dolu ' + (cls || '') });
  const iki = (c) => {
    const g = el('div', 'k1-iki');
    const sol = el('div', 'viz-stage k1-sahne');
    const sag = canli();
    g.append(sol, sag);
    c.append(g);
    return [sol, sag];
  };
  const kutular = (liste) => liste.map(([ad, d, cls]) => `<div class="${cls || ''}"><span>${ad}</span><b>${d}</b></div>`).join('');

  // ---------------------------------------------------------------- 1) devreyi dal dal kurma
  const YT = 45;
  const YB = 205;
  const DAL = [
    { id: 'V', ad: 'Gerilim kaynağı', u: ['a', 'c'], tip: 'V', yon: 'yukari', x: 60, y: 125 },
    { id: 'R1', ad: 'Üst direnç', u: ['a', 'b'], tip: 'R', x: 115, y: YT },
    { id: 'R2', ad: 'Orta direnç', u: ['b', 'c'], tip: 'R', dik: true, x: 170, y: 125 },
    { id: 'R3', ad: 'Sağ direnç', u: ['b', 'c'], tip: 'R', dik: true, x: 270, y: 125 },
    { id: 'I', ad: 'Akım kaynağı', u: ['c', 'b'], tip: 'I', yon: 'yukari', x: 370, y: 125 },
  ];
  // Eklenmiş dallar → sayılar ve kapanan camlar. Camlar şekilden ayrı sayılır, formülden bulunmaz.
  function kurDurum(ids) {
    const v = DAL.filter((d) => ids.includes(d.id));
    const dug = new Set(['a']);
    v.forEach((d) => d.u.forEach((k) => dug.add(k)));
    const yol = v.filter((d) => d.dik || d.tip === 'I').map((d) => d.x); // b ile c arasındaki yollar
    if (ids.includes('V') && ids.includes('R1')) yol.unshift(60);
    const goz = yol.slice(1).map((x, k) => [yol[k], x]);
    return { b: v.length, n: dug.size, l: goz.length, dug, goz };
  }
  V.reg.dalDalKur = function (host) {
    const c = kart(host, 'Devreyi dal dal kurma', 'k3');
    let var_ = [];
    let kayit = [];
    let not = '';
    const [sol, ac] = iki(c);
    const sy = el('div', 'k3-say');
    const r0 = el('div', 'viz-row k1-sat');
    const r = el('div', 'viz-row k1-sat');
    const tb = el('div', 'k3-kay');
    c.append(sy, r0, r, tb);
    r0.append(el('span', 'viz-lbl', 'Dal ekle:'));
    const bt = {};
    DAL.forEach((d) => (bt[d.id] = dugme(r0, `${d.ad} (${d.u.join('–')})`, () => ekle(d.id), 'primary-soft')));
    const sira = dugme(r, 'Tablodaki sıradaki dalı ekle', () => ekle(DAL.find((d) => !var_.includes(d.id)).id), 'primary');
    const geri = dugme(r, 'Son dalı geri al', () => {
      kayit.pop();
      var_.pop();
      not = kayit.length ? 'Son dal çıkarıldı.' : '';
      ciz();
    });
    dugme(r, 'Baştan', () => {
      var_ = [];
      kayit = [];
      not = '';
      ciz();
    });
    function ekle(id) {
      const d = DAL.find((x) => x.id === id);
      const o = kurDurum(var_);
      const eksik = d.u.filter((k) => !o.dug.has(k));
      if (eksik.length === 2) {
        not = `<b>Bu dal henüz eklenemez.</b> İki ucu da (${d.u.join(' ve ')}) şimdiye kadar kurduğun parçaya değmiyor. Önce ${d.u.join(' ya da ')} düğümüne ulaşan bir dal ekle.`;
        return ciz();
      }
      var_.push(id);
      const s = kurDurum(var_);
      const yeni = eksik.length === 1;
      kayit.push([d.ad, yeni ? 'yeni düğüm ' + eksik[0] : 'yol kapandı, yeni göz', s]);
      not = yeni
        ? `<b>Yeni düğüm: ${eksik[0]}.</b> Dalın bir ucu ${d.u.find((k) => k !== eksik[0])} düğümünde, öbür ucu boş kâğıda uzandı. Kapalı yol oluşmadı. ${M('b')} ve ${M('n')} bir arttı, ${M('l')} aynı kaldı.`
        : `<b>Yol kapandı.</b> ${d.u[0]} ve ${d.u[1]} düğümleri zaten vardı ve aralarında bir yol vardı. Şimdi ikinci bir yol geldi, ikisi birlikte bir halka oluşturdu. ${M('b')} ve ${M('l')} bir arttı, ${M('n')} aynı kaldı.`;
      ciz();
    }
    function ciz() {
      const s = kurDurum(var_);
      const vr = (id) => var_.includes(id);
      let o = '';
      s.goz.forEach(([x1, x2]) => (o += `<rect class="k3-cam" x="${x1 + 5}" y="${YT + 5}" width="${x2 - x1 - 10}" height="${YB - YT - 10}" rx="6"/>`));
      // hayalet teller, sonra kurulu düğümlerin rengi ve telleri
      o += `<g class="k3-yok">${D.tel([[92, YT], [60, YT], [60, YB], [370, YB], [370, YT], [138, YT]])}${[170, 270].map((x) => D.tel([[x, YT], [x, 102]]) + D.tel([[x, 148], [x, YB]])).join('')}</g>`;
      const xb = DAL.filter((d) => d.u.includes('b') && vr(d.id)).map((d) => (d.id === 'R1' ? 170 : d.x));
      const xc = DAL.filter((d) => d.u.includes('c') && vr(d.id)).map((d) => d.x);
      const alt = [];
      const tel = [];
      if (vr('V')) alt.push([[[60, YT], [60, 98]], 'd0']), tel.push([[60, YT], [60, YB]]);
      if (vr('R1')) alt.push([[[60, YT], [88, YT]], 'd0'], [[[142, YT], [170, YT]], 'd1']), tel.push([[60, YT], [92, YT]], [[138, YT], [170, YT]]);
      if (xb.length > 1) alt.push([[[Math.min(...xb), YT], [Math.max(...xb), YT]], 'd1']), tel.push([[Math.min(...xb), YT], [Math.max(...xb), YT]]);
      if (xc.length > 1) alt.push([[[Math.min(...xc), YB], [Math.max(...xc), YB]], 'd2']), tel.push([[Math.min(...xc), YB], [Math.max(...xc), YB]]);
      DAL.forEach((d) => {
        if (!vr(d.id) || d.id === 'R1') return;
        if (d.id !== 'V') alt.push([[[d.x, YT], [d.x, 98]], 'd1']), tel.push([[d.x, YT], [d.x, 102]], [[d.x, 148], [d.x, YB]]);
        alt.push([[[d.x, 152], [d.x, YB]], 'd2']);
      });
      alt.forEach(([p, k]) => (o += boya(p, k)));
      tel.forEach((p) => (o += D.tel(p)));
      o += D.dugum(60, YT);
      const son = var_[var_.length - 1];
      DAL.forEach((d) => (o += `<g data-id="${d.id}" class="k3-kur ${vr(d.id) ? (d.id === son ? 'k3-son' : '') : 'k3-yok k3-tik'}">${ciz1(d, '')}</g>`));
      o += D.yazi(60, 24, 'a', 'k3-ad d0');
      if (s.dug.has('b')) o += D.yazi(Math.min(...xb) === 170 && xb.length < 2 ? 170 : (Math.min(...xb) + Math.max(...xb)) / 2, 24, 'b', 'k3-ad d1');
      if (s.dug.has('c')) o += D.yazi((Math.min(...xc) + Math.max(...xc)) / 2, 228, 'c', 'k3-ad d2');
      s.goz.forEach(([x1, x2], k) => (o += D.yazi((x1 + x2) / 2 + 2, 125, 'göz ' + (k + 1), 'dv-k')));
      sol.innerHTML = D.svg(430, 244, o, `Kurulan devre: ${s.b} dal, ${s.n} düğüm, ${s.l} göz`);
      sol.querySelectorAll('.k3-tik').forEach((g) => (g.onclick = () => ekle(g.dataset.id)));
      const t = kayit[kayit.length - 1];
      const art = t && !/geri|çıkarıldı|eklenemez/.test(not) ? (t[1][0] === 'y' && t[1].startsWith('yeni') ? 'n' : 'l') : '';
      sy.innerHTML = kutular([
        ['Dal ' + M('b'), s.b, art ? 'art' : ''],
        ['Düğüm ' + M('n'), s.n, art === 'n' ? 'art' : ''],
        ['Göz ' + M('l'), s.l, art === 'l' ? 'art' : ''],
        [FOR, `${s.l} + ${s.n} − 1 = ${s.l + s.n - 1}`, 'es'],
      ]);
      const bitti = var_.length === DAL.length;
      ac.innerHTML =
        `<p>${not || 'Kâğıtta yalnız <b>a</b> noktası var: ' + `${M('b')} = 0, ${M('n')} = 1, ${M('l')} = 0. ` + 'Soluk çizilmiş dallardan birini ekle. Her dal ya yeni bir düğüm getirir ya da bir göz kapatır.'}</p>` +
        (bitti ? `<p class="k1-not"><b>Devre tamam:</b> ${M('b')} = 5, ${M('n')} = 3, ${M('l')} = 3. Hangi sırayla eklersen ekle aynı sayılara varırsın. “Baştan” deyip başka bir sırayla dene.</p>` : var_.length ? `<p class="k1-h">${M('b')} = ${s.b} ve ${FOR} = ${s.l + s.n - 1}: eşitlik her adımda tutuyor.</p>` : '');
      DAL.forEach((d) => (bt[d.id].disabled = vr(d.id)));
      sira.disabled = bitti;
      geri.disabled = !var_.length;
      tb.innerHTML = kayit.length
        ? `<table class="k3-tb"><thead><tr><th scope="col">Eklenen dal</th><th scope="col">Ne yaptı?</th>${['b', 'n', 'l'].map((x) => `<th scope="col">${M(x)}</th>`).join('')}</tr></thead><tbody>${kayit
            .map(([a, n, z]) => `<tr><th scope="row">${a}</th><td>${n}</td><td>${z.b}</td><td>${z.n}</td><td>${z.l}</td></tr>`)
            .join('')}</tbody></table>`
        : '';
    }
    ciz();
  };

  // ---------------------------------------------------------------- 2) düğüm, dal, göz boyama
  // dug: [ad, teller, çizili nokta sayısı, açıklama, etiketin yeri]; el: iki ucu u; goz: çokgen, etiketin yeri
  const TOPO = {
    s1: {
      ad: 'Soru 3.1',
      W: 440, H: 250,
      nokta: [[60, 45], [180, 45], [280, 45], [380, 45], [60, 205], [180, 205], [280, 205], [380, 205]],
      dug: [
        ['a', [[[60, 108], [60, 45], [97, 45]]], 'Burada yalnız iki eleman birleşiyor: <i class="dv-i">V</i><sub>1</sub> ve <i class="dv-i">R</i><sub>1</sub>. İki dal da bir düğüm yapmaya yeter.', [60, 22]],
        ['b', [[[143, 45], [380, 45], [380, 108]], [[180, 45], [180, 102]], [[280, 45], [280, 102]]], 'Bu telin üstünde <b>üç</b> nokta çizili. Aralarında eleman yok, üçü <b>tek</b> düğüm.', [280, 22]],
        ['c', [[[60, 142], [60, 205], [380, 205], [380, 142]], [[180, 205], [180, 148]], [[280, 205], [280, 148]]], 'Alt telde <b>dört</b> nokta çizili. Aralarında eleman yok, dördü <b>tek</b> düğüm.', [220, 230]],
      ],
      el: [
        { ad: 'V_1', tip: 'V', yon: 'yukari', x: 60, y: 125, u: 'ac', e: [34, 125, 'end'] },
        { ad: 'R_1', tip: 'R', x: 120, y: 45, u: 'ab', e: [120, 22] },
        { ad: 'R_2', tip: 'R', dik: true, x: 180, y: 125, u: 'bc', e: [196, 125, 'start'] },
        { ad: 'R_3', tip: 'R', dik: true, x: 280, y: 125, u: 'bc', e: [296, 125, 'start'] },
        { ad: 'I_1', tip: 'I', yon: 'yukari', x: 380, y: 125, u: 'bc', e: [406, 125, 'start'] },
      ],
      goz: [[[[60, 45], [180, 45], [180, 205], [60, 205]], [120, 172]], [[[180, 45], [280, 45], [280, 205], [180, 205]], [230, 172]], [[[280, 45], [380, 45], [380, 205], [280, 205]], [330, 172]]],
      dis: [[60, 45], [380, 45], [380, 205], [60, 205]],
    },
    s2: {
      ad: 'Soru 3.2',
      W: 440, H: 250,
      nokta: [[60, 45], [160, 45], [280, 45], [380, 45], [60, 205], [160, 205], [280, 205], [380, 205]],
      dug: [
        ['a', [[[60, 102], [60, 45], [197, 45]], [[160, 45], [160, 102]]], 'İki nokta çizili, aralarında yalnız tel var: <b>tek</b> düğüm. <i class="dv-i">R</i><sub>3</sub>’e gelince boya durur.', [110, 22]],
        ['b', [[[243, 45], [380, 45], [380, 102]], [[280, 45], [280, 108]]], '<i class="dv-i">R</i><sub>3</sub>’ün sağında kalan iki nokta. Aralarında eleman yok: <b>tek</b> düğüm.', [330, 22]],
        ['c', [[[60, 148], [60, 205], [380, 205], [380, 148]], [[160, 205], [160, 148]], [[280, 205], [280, 142]]], 'Alt tel baştan sona kesintisiz. Dört nokta, <b>tek</b> düğüm.', [220, 230]],
      ],
      el: [
        { ad: 'R_1', tip: 'R', dik: true, x: 60, y: 125, u: 'ac', e: [44, 125, 'end'] },
        { ad: 'R_2', tip: 'R', dik: true, x: 160, y: 125, u: 'ac', e: [176, 125, 'start'] },
        { ad: 'R_3', tip: 'R', x: 220, y: 45, u: 'ab', e: [220, 22] },
        { ad: 'V_1', tip: 'V', yon: 'yukari', x: 280, y: 125, u: 'bc', e: [306, 125, 'start'] },
        { ad: 'R_4', tip: 'R', dik: true, x: 380, y: 125, u: 'bc', e: [396, 125, 'start'] },
      ],
      goz: [[[[60, 45], [160, 45], [160, 205], [60, 205]], [110, 172]], [[[160, 45], [280, 45], [280, 205], [160, 205]], [220, 172]], [[[280, 45], [380, 45], [380, 205], [280, 205]], [330, 172]]],
      dis: [[60, 45], [380, 45], [380, 205], [60, 205]],
    },
    kose: {
      ad: 'Noktasız köşe',
      W: 440, H: 250,
      nokta: [[210, 45], [210, 205]],
      dug: [
        ['a', [[[60, 108], [60, 45], [112, 45]]], 'Köşeye nokta <b>çizilmemiş</b>, ama <i class="dv-i">V</i><sub>1</sub> ile <i class="dv-i">R</i><sub>1</sub> burada birleşiyor. İki dalı birleştiren yer düğümdür.', [60, 22]],
        ['b', [[[158, 45], [272, 45]], [[210, 45], [210, 102]]], '<i class="dv-i">R</i><sub>1</sub>, <i class="dv-i">R</i><sub>2</sub> ve <i class="dv-i">R</i><sub>3</sub> burada birleşiyor. Nokta çizilmiş, görmesi kolay.', [210, 22]],
        ['c', [[[318, 45], [380, 45], [380, 102]]], 'En çok atlanan düğüm bu. Köşeye nokta <b>çizilmemiş</b>, ama <i class="dv-i">R</i><sub>3</sub> ile <i class="dv-i">R</i><sub>4</sub>’ü birleştiriyor. Saymazsan formül tutmaz.', [380, 22]],
        ['d', [[[60, 142], [60, 205], [380, 205], [380, 148]], [[210, 205], [210, 148]]], 'Alt tel kesintisiz, baştan sona <b>tek</b> düğüm.', [135, 230]],
      ],
      el: [
        { ad: 'V_1', tip: 'V', yon: 'yukari', x: 60, y: 125, u: 'ad', e: [34, 125, 'end'] },
        { ad: 'R_1', tip: 'R', x: 135, y: 45, u: 'ab', e: [135, 22] },
        { ad: 'R_2', tip: 'R', dik: true, x: 210, y: 125, u: 'bd', e: [226, 125, 'start'] },
        { ad: 'R_3', tip: 'R', x: 295, y: 45, u: 'bc', e: [295, 22] },
        { ad: 'R_4', tip: 'R', dik: true, x: 380, y: 125, u: 'cd', e: [396, 125, 'start'] },
      ],
      goz: [[[[60, 45], [210, 45], [210, 205], [60, 205]], [135, 172]], [[[210, 45], [380, 45], [380, 205], [210, 205]], [295, 172]]],
      dis: [[60, 45], [380, 45], [380, 205], [60, 205]],
    },
    kopru: {
      ad: 'Köprü',
      W: 440, H: 280,
      nokta: [[270, 40], [170, 140], [370, 140], [270, 240]],
      dug: [
        ['a', [[[60, 123], [60, 40], [270, 40], [236, 74]], [[270, 40], [304, 74]]], 'Üst tel de bu düğüme dahil. Kaynağın üst ucundan köprünün tepesine kadar hiçbir eleman yok.', [270, 18]],
        ['b', [[[204, 106], [170, 140], [204, 174]], [[170, 140], [247, 140]]], '<i class="dv-i">R</i><sub>1</sub>, <i class="dv-i">R</i><sub>3</sub> ve <i class="dv-i">R</i><sub>5</sub> burada birleşiyor.', [152, 140]],
        ['c', [[[336, 106], [370, 140], [336, 174]], [[370, 140], [293, 140]]], '<i class="dv-i">R</i><sub>2</sub>, <i class="dv-i">R</i><sub>4</sub> ve <i class="dv-i">R</i><sub>5</sub> burada birleşiyor.', [388, 140]],
        ['d', [[[60, 157], [60, 240], [270, 240], [236, 206]], [[270, 240], [304, 206]]], 'Alt tel de bu düğüme dahil. Kaynağın alt ucundan köprünün dibine kadar yalnız tel var.', [270, 263]],
      ],
      el: [
        { ad: 'V_1', tip: 'V', yon: 'yukari', x: 60, y: 140, u: 'ad', e: [34, 140, 'end'] },
        { ad: 'R_1', tip: 'R', don: 135, x: 220, y: 90, u: 'ab', e: [198, 78, 'end'] },
        { ad: 'R_2', tip: 'R', don: 45, x: 320, y: 90, u: 'ac', e: [342, 78, 'start'] },
        { ad: 'R_3', tip: 'R', don: 45, x: 220, y: 190, u: 'bd', e: [198, 204, 'end'] },
        { ad: 'R_4', tip: 'R', don: 135, x: 320, y: 190, u: 'cd', e: [342, 204, 'start'] },
        { ad: 'R_5', tip: 'R', x: 270, y: 140, u: 'bc', e: [270, 119] },
      ],
      goz: [[[[60, 40], [270, 40], [170, 140], [270, 240], [60, 240]], [108, 140]], [[[270, 40], [370, 140], [170, 140]], [270, 88]], [[[170, 140], [370, 140], [270, 240]], [270, 186]]],
      dis: [[60, 40], [270, 40], [370, 140], [270, 240], [60, 240]],
    },
  };
  V.reg.topoloji = function (host) {
    const c = kart(host, 'Devrede düğüm, dal ve göz boyama', 'k3');
    let q;
    let bul;
    let dis = false;
    secim(c, 'Devre', Object.entries(TOPO).map(([k, x]) => [k, x.ad]), 's1', kur);
    const [sol, ac] = iki(c);
    const sy = el('div', 'k3-say');
    const r = el('div', 'viz-row k1-sat');
    c.append(sy, r);
    dugme(r, 'Saydım, kontrol et', () => {
      const e = [['tel (düğüm)', q.dug.length - bul.d.size], ['eleman (dal)', q.el.length - bul.b.size], ['boşluk (göz)', q.goz.length - bul.g.size]].filter((x) => x[1]);
      yaz(
        e.length
          ? `<p class="k1-hukum pa">Henüz tamam değil</p><p>Dokunmadığın yerler var: ${e.map(([a, k]) => `<b>${k} ${a}</b>`).join(', ')}. Boyasız tel, renksiz eleman ya da boş cam ara.</p>`
          : `<p class="k1-hukum ak">Sayım tamam ve formül tutuyor</p><p>${tamam()}</p>`
      );
    }, 'primary');
    const bD = dugme(r, 'Dış çerçeve göz mü?', () => {
      dis = !dis;
      guncelle();
      yaz(
        dis
          ? `<p class="k1-hukum">Döngü, ama göz değil</p><p>Kesikli yol kapalıdır: çıktığın noktaya dönersin. Bu yüzden <b>döngüdür</b>. Ama içinde ${q.goz.length} cam daha var. İçinde başka döngü olan döngü <b>göz sayılmaz</b>.</p>`
          : '<p>Dış çerçeve gizlendi. Boşluklara dokunarak gözleri say.</p>'
      );
    }, 'primary-soft');
    dugme(r, 'Hepsini göster', () => {
      q.dug.forEach((x, k) => bul.d.add(k));
      q.el.forEach((x, k) => bul.b.add(k));
      q.goz.forEach((x, k) => bul.g.add(k));
      guncelle();
      yaz(`<p>${tamam()}</p>`);
    });
    dugme(r, 'Baştan', () => kur(Object.keys(TOPO).find((k) => TOPO[k] === q)));
    const yaz = (h) => (ac.innerHTML = h);
    const tamam = () => `${M('b')} = ${q.el.length} dal, ${M('n')} = ${q.dug.length} düğüm, ${M('l')} = ${q.goz.length} göz. ${FOR} = ${q.goz.length} + ${q.dug.length} − 1 = <b>${q.goz.length + q.dug.length - 1}</b>, dal sayısıyla aynı.`;
    function kur(k) {
      q = TOPO[k];
      bul = { d: new Set(), b: new Set(), g: new Set() };
      dis = false;
      const hedef = (t, i, ad, ic) => `<g class="k3-hdf k3-${t}" data-t="${t}" data-i="${i}" tabindex="0" role="button" aria-pressed="false" aria-label="${ad}">${ic}</g>`;
      let o = '';
      q.goz.forEach(([p, e], i) => (o += hedef('g', i, `Boşluk ${i + 1}`, `<polygon points="${nok(p)}"/>${D.yazi(...e, 'göz ' + (i + 1), 'dv-k')}`)));
      q.dug.forEach(([ad, tel, , e], i) => (o += hedef('d', i, `Tel ${i + 1}`, tel.map((p) => `<polyline class="k3-tut" points="${nok(p)}"/>` + boya(p, 'd' + i) + D.tel(p)).join('') + D.yazi(...e, ad, 'k3-ad d' + i))));
      q.nokta.forEach((p) => (o += D.dugum(...p)));
      o += `<polygon class="k3-dis" points="${nok(q.dis)}"/>`;
      q.el.forEach((x, i) => (o += hedef('b', i, `Eleman ${x.ad.replace('_', '')}`, ciz1(x, '') + D.yazi(x.e[0], x.e[1], x.ad, '', x.e[2]))));
      sol.innerHTML = D.svg(q.W, q.H, o, q.ad + ' devresi, tellere, elemanlara ve boşluklara dokunulabilir').replace('role="img"', 'role="group"');
      sol.querySelectorAll('.k3-hdf').forEach((g) => {
        g.onclick = () => dokun(g.dataset.t, +g.dataset.i);
        g.onkeydown = (e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          dokun(g.dataset.t, +g.dataset.i);
        };
      });
      guncelle();
      yaz('<p>Bir <b>tele</b> dokun: elemana gelene kadar ulaşabildiğin her yer boyanır, bu bir düğümdür. Bir <b>elemana</b> dokun: dal sayılır. Bir <b>boşluğa</b> dokun: göz sayılır.</p><p class="k1-kck">Klavyede: Tab ile gez, Enter ile seç.</p>');
    }
    function dokun(t, i) {
      const once = bul[t].has(i);
      bul[t].add(i);
      guncelle();
      const bas = once ? '<p class="k1-not">Bunu zaten saydın, sayı değişmedi.</p>' : '';
      if (t === 'd') yaz(`<p class="k1-hukum">Düğüm ${q.dug[i][0]}</p><p>${q.dug[i][2]}</p>${bas}`);
      else if (t === 'b') {
        const x = q.el[i];
        yaz(`<p class="k1-hukum">Dal: ${D.html(x.ad)}</p><p>Üzerinde bir eleman var, bu yüzden bir daldır. ${x.u[0]} ile ${x.u[1]} düğümlerini bağlıyor. Düz tel ise dal sayılmaz.</p>${bas}`);
      } else yaz(`<p class="k1-hukum">Göz ${i + 1}</p><p>Bir pencere camı: çevresi kapalı bir yol, içinden hiçbir dal geçmiyor. Bu yüzden gözdür.</p>${bas}`);
      if (!once && bul.d.size === q.dug.length && bul.b.size === q.el.length && bul.g.size === q.goz.length) ac.insertAdjacentHTML('beforeend', `<p class="k1-not"><b>Hepsi bulundu.</b> ${tamam()}</p>`);
    }
    function guncelle() {
      sol.querySelectorAll('.k3-hdf').forEach((g) => {
        const v = bul[g.dataset.t].has(+g.dataset.i);
        g.classList.toggle('var', v);
        g.setAttribute('aria-pressed', v);
      });
      sol.querySelector('.k3-dis').classList.toggle('var', dis);
      bD.classList.toggle('on', dis);
      bD.setAttribute('aria-pressed', dis);
      const [b, n, l] = [bul.b.size, bul.d.size, bul.g.size];
      sy.innerHTML = kutular([['Dal ' + M('b'), b], ['Düğüm ' + M('n'), n], ['Göz ' + M('l'), l], [FOR, n ? `${l} + ${n} − 1 = ${l + n - 1}` : '–', 'es']]);
    }
    kur('s1');
  };

  // ---------------------------------------------------------------- 3) KCL'de ok yönü ve işaret
  // d: bilinen üç akım {gir, I}; gir4: bilinmeyen I4'ün oku. Sonuç: I4 ve gerçek giren/çıkan toplamlar
  function kclHesap(d, gir4) {
    const S = d.reduce((t, x) => t + (x.gir ? x.I : -x.I), 0); // bilinenlerden düğüme net giren
    const I4 = gir4 ? -S : S;
    const hep = [...d, { gir: gir4, I: I4 }];
    const net = hep.map((x) => (x.gir ? x.I : -x.I));
    return { I4, hep, net, giren: net.filter((x) => x > 0).reduce((a, b) => a + b, 0), cikan: -net.filter((x) => x < 0).reduce((a, b) => a + b, 0) };
  }
  // Seçilen yazımda terimin işareti (+1 / −1); 'gc' yazımında işaret yok, taraf var
  const kclIsaret = (yaz, gir) => (yaz === 'gc' ? 1 : (yaz === 'ca') === gir ? -1 : 1);
  V.reg.kclYon = function (host) {
    const c = kart(host, 'KCL’de ok yönü ve terimin işareti', 'k3');
    const YER = ['soldaki', 'üstteki', 'sağdaki', 'alttaki'];
    const bas = () => [{ gir: true, I: 5 }, { gir: true, I: 2 }, { gir: false, I: 4 }];
    let d = bas();
    let gir4 = false;
    let yz = 'gc';
    let not = '';
    const YAD = { gc: 'Giren = çıkan', ca: 'Çıkan artı', ga: 'Giren artı' };
    const sec = secim(c, 'Yazım', Object.entries(YAD), 'gc', (k) => {
      yz = k;
      not = `Yalnız yazımı değiştirdin. ${k === 'gc' ? 'Her akım kendi tarafına geçti.' : 'Terimlerin işareti değişti.'} <b><i class="dv-i">I</i><sub>4</sub> aynı kaldı</b>: üç yazım da aynı denklem.`;
      ciz();
    });
    const [sol, ac] = iki(c);
    const tb = el('div', 'k3-kay');
    const kon = el('div', 'k3-kol');
    const r = el('div', 'viz-row k1-sat');
    c.append(tb, kon, r);
    const ks = d.map((x, k) => {
      const g = el('div', 'k3-kutu');
      kon.append(g);
      const s = kaydir(g, 'I' + '₁₂₃'[k], { min: -6, max: 6, val: x.I, yaz: (v) => say(v) + ' A' }, (v) => {
        d[k].I = v;
        not = v < 0 ? `<i class="dv-i">I</i><sub>${k + 1}</sub> eksi. Denklemdeki terimi <b>değişmedi</b>, çünkü terimi ok belirler. Eksi, yerine koyarken gelir. Gerçekte akım okun tersine akıyor.` : '';
        ciz();
      });
      dugme(g, 'Oku çevir', () => {
        d[k].gir = !d[k].gir;
        not = `<i class="dv-i">I</i><sub>${k + 1}</sub> oku artık <b>${d[k].gir ? 'giriyor' : 'çıkıyor'}</b>, terimi ${yz === 'gc' ? 'eşitliğin öbür tarafına geçti' : 'işaret değiştirdi'}. ${d[k].I ? 'Değer aynı kaldığı için gerçek akım da ters döndü. Bu artık <b>başka bir devre</b>, <i class="dv-i">I</i><sub>4</sub> da değişti.' : 'Akım 0 olduğu için <i class="dv-i">I</i><sub>4</sub> değişmedi.'}`;
        ciz();
      }, 'primary-soft');
      dugme(g, 'Oku ve işareti çevir', () => {
        d[k].gir = !d[k].gir;
        d[k].I = d[k].I ? -d[k].I : 0;
        s.set(d[k].I);
        not = `<i class="dv-i">I</i><sub>${k + 1}</sub> okunu ters çizip değerini de eksiyle çarptın. İki değişiklik birbirini götürdü: <b>aynı fiziksel akım</b>, bu yüzden <i class="dv-i">I</i><sub>4</sub> değişmedi.`;
        ciz();
      });
      return s;
    });
    dugme(r, 'Bilinmeyen I₄ okunu çevir', () => {
      gir4 = !gir4;
      not = 'Bilinmeyenin okunu ters seçtin. Sonucun <b>yalnız işareti</b> değişti, gerçek akım aynı. Bu yüzden oku yanlış seçmekten korkma.';
      ciz();
    }, 'primary');
    dugme(r, 'Baştan', () => {
      d = bas();
      d.forEach((x, k) => ks[k].set(x.I));
      gir4 = false;
      yz = 'gc';
      sec('gc');
      not = '';
      ciz();
    });
    function ciz() {
      const h = kclHesap(d, gir4);
      const M = [170, 125];
      const UC = [[24, 125], [170, 14], [316, 125], [170, 236]];
      const ICE = ['sag', 'asagi', 'sol', 'yukari']; // düğüme giren yön
      const OY = [[84, 125], [170, 60], [256, 125], [170, 190]];
      const EY = [[84, 102], [186, 60, 'start'], [256, 102], [186, 190, 'start']];
      let o = '';
      UC.forEach((u) => (o += D.tel([u, M])));
      h.net.forEach((n, k) => (o += D.yuk(n > 0 ? [UC[k], M] : [M, UC[k]], n ? 10 + 9 * Math.min(8, Math.abs(n)) : 0, n > 0 ? 'k3-gir' : 'k3-cik')));
      o += `<circle class="k3-mrk" cx="${M[0]}" cy="${M[1]}" r="8"/>`;
      h.hep.forEach((x, k) => {
        o += D.ok(...OY[k], x.gir ? ICE[k] : D.ters(ICE[k])) + D.yazi(EY[k][0], EY[k][1], `I_${k + 1} = ${k === 3 ? '?' : say(x.I) + ' A'}`, k === 3 ? 'dv-vur' : 'dv-akim', EY[k][2]);
      });
      sol.innerHTML = D.svg(340, 250, o, 'Dört dallı düğüm: ' + h.hep.map((x, k) => `I${k + 1} ${x.gir ? 'giriyor' : 'çıkıyor'}${k < 3 ? ', ' + say(x.I) + ' amper' : ''}`).join('; '));
      const ad = (k) => `<i class="dv-i">I</i><sub>${k + 1}</sub>`;
      const dg = (k) => (k === 3 ? ad(3) : par(h.hep[k].I));
      const tum = [0, 1, 2, 3];
      let e1;
      let e2;
      if (yz === 'gc') {
        const g = tum.filter((k) => h.hep[k].gir);
        const q = tum.filter((k) => !h.hep[k].gir);
        const t = (l, f) => l.map(f).join(' + ') || '0';
        e1 = `${t(g, ad)} = ${t(q, ad)}`;
        e2 = `${t(g, dg)} = ${t(q, dg)}`;
      } else {
        const t = (f) => tum.map((k, i) => (kclIsaret(yz, h.hep[k].gir) < 0 ? (i ? ' − ' : '−') : i ? ' + ' : '') + f(k)).join('') + ' = 0';
        e1 = t(ad);
        e2 = t(dg);
      }
      ac.innerHTML =
        `<p class="k1-h k3-den">${e1}</p><p class="k1-h">${e2}</p><p class="k1-hukum">${ad(3)} = ${say(h.I4)} A</p><p>` +
        (h.I4 === 0
          ? 'Alt daldan akım geçmiyor: öbür üç akım kendi arasında dengeli.'
          : `${h.I4 > 0 ? 'Artı: gerçek akım okla aynı yönde' : 'Eksi: gerçek akım okun <b>tersine</b>'}, ${h.net[3] > 0 ? 'düğüme giriyor' : 'düğümden çıkıyor'}.`) +
        ` Gerçekte giren toplam <b>${say(h.giren)} A</b>, çıkan toplam <b>${say(h.cikan)} A</b>.</p>` +
        (not ? `<p class="k1-not">${not}</p>` : '');
      tb.innerHTML =
        '<table class="k3-tb"><thead><tr><th scope="col">Dal</th><th scope="col">Ok</th><th scope="col">Terim</th><th scope="col">Değer</th><th scope="col">Gerçekte</th></tr></thead><tbody>' +
        tum
          .map((k) => {
            const x = h.hep[k];
            const tr = yz === 'gc' ? `${ad(k)}, ${x.gir ? 'solda' : 'sağda'}` : (kclIsaret(yz, x.gir) < 0 ? '−' : '+') + ad(k);
            const n = h.net[k];
            return `<tr><th scope="row"><span class="k3-gn">${YER[k]} </span>${ad(k)}</th><td>${x.gir ? 'giriyor' : 'çıkıyor'}</td><td>${tr}</td><td>${say(x.I)} A</td><td class="${n > 0 ? 'k3-yg' : n < 0 ? 'k3-yc' : ''}">${n ? say(Math.abs(n)) + ' A ' + (n > 0 ? 'giriyor' : 'çıkıyor') : 'akım yok'}</td></tr>`;
          })
          .join('') +
        '</tbody></table>';
    }
    ciz();
  };

  // ---------------------------------------------------------------- 4) KVL: döngüyü dolaşma
  // Sıra saat yönünde, sol alt köşeden başlar. art: + ucun yönü. Değer eksi olabilir.
  const SAAT = { sol: 'yukari', ust: 'sag', ust1: 'sag', ust2: 'sag', sag: 'asagi', alt: 'sol' };
  const KVL = {
    uc: { ad: 'Üç eleman', el: [['sol', 'V', '24 V kaynak', '', 24, 'yukari'], ['ust', 'kutu', 'Eleman 1', '1', 6, 'sol'], ['sag', 'kutu', 'Eleman 2', '2', 18, 'yukari']] },
    dort: { ad: 'Dört eleman', el: [['sol', 'V', '12 V kaynak', '', 12, 'yukari'], ['ust', 'kutu', 'Eleman 1', '1', 5, 'sol'], ['sag', 'kutu', 'Eleman 2', '2', 3, 'yukari'], ['alt', 'kutu', 'Eleman 3', '3', 4, 'sag']] },
    bes: { ad: 'Ters bağlı kaynak', el: [['sol', 'V', '20 V kaynak', '', 20, 'yukari'], ['ust1', 'kutu', 'Eleman 1', '1', 5, 'sol'], ['ust2', 'V', '8 V kaynak', '', 8, 'sag'], ['sag', 'kutu', 'Eleman 2', '2', 17, 'yukari'], ['alt', 'kutu', 'Eleman 3', '3', 6, 'sag']] },
    eksi: { ad: 'Eksi değerli gerilim', el: [['sol', 'V', '10 V kaynak', '', 10, 'yukari'], ['ust', 'kutu', 'Eleman 1', '1', 4, 'sol'], ['sag', 'kutu', 'Eleman 2', '2', -6, 'asagi']] },
  };
  Object.values(KVL).forEach((q) => (q.el = q.el.map(([yer, tip, ad, kisa, v, art]) => ({ yer, tip, ad, kisa, v, art }))));
  // Dolaşma sırası ve ilk görülen uç (+1 / −1)
  function kvlSira(q, saat) {
    const s = q.el.map((x) => {
      const yon = saat ? SAAT[x.yer] : D.ters(SAAT[x.yer]);
      return Object.assign({}, x, { yon, ilk: D.artidanGirer(x.art, yon) ? 1 : -1 });
    });
    return saat ? s : s.reverse();
  }
  const KP = { L: 88, R: 368, T: 52, B: 218 };
  const KY = { sol: [KP.L, 135], ust: [228, KP.T], ust1: [160, KP.T], ust2: [292, KP.T], sag: [KP.R, 135], alt: [228, KP.B] };
  const UCAD = { yukari: 'aşağıdan', asagi: 'yukarıdan', sag: 'soldan', sol: 'sağdan' };
  V.reg.kvlDolas = function (host) {
    const c = kart(host, 'KVL: döngüyü eleman eleman dolaşma', 'k3 k3-kvl');
    c.tabIndex = 0;
    let q = KVL.uc;
    let saat = true;
    let s;
    let isr; // seçilen işaretler
    let ipucu = false;
    let yurudu = null;
    const ust = el('div', 'k3-ust');
    c.append(ust);
    secim(ust, 'Döngü', Object.entries(KVL).map(([k, x]) => [k, x.ad]), 'uc', (k) => {
      q = KVL[k];
      kur();
    });
    secim(ust, 'Dolaşma yönü', [['s', 'Saat yönü'], ['t', 'Ters yön']], 's', (k) => {
      saat = k === 's';
      kur();
    });
    const g = el('div', 'k1-iki esit');
    const sol = el('div', 'viz-stage k1-sahne');
    const gr = el('div', 'viz-stage k1-sahne');
    g.append(sol, gr);
    const cip = el('div', 'k3-cip');
    cip.setAttribute('role', 'group');
    cip.setAttribute('aria-label', 'Yazdığın terimler');
    const ac = canli();
    const r = el('div', 'viz-row k1-sat');
    c.append(g, cip, ac, r);
    const bA = dugme(r, 'İlk uç +, artı yaz', () => sec(1), 'primary-soft');
    const bE = dugme(r, 'İlk uç −, eksi yaz', () => sec(-1), 'primary-soft');
    const bI = dugme(r, 'İpucu', () => {
      ipucu = true;
      ciz();
    });
    const bG = dugme(r, 'Geri al', () => {
      isr.pop();
      ipucu = false;
      ciz();
    });
    dugme(r, 'Baştan', kur);
    r.append(el('span', 'viz-hint', 'Kutu seçiliyken + ve − tuşları da çalışır.'));
    c.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isr.length >= s.length) return;
      if (e.key === '+') sec(1);
      else if (e.key === '-' || e.key === '−') sec(-1);
      else return;
      e.preventDefault();
    });
    function kur() {
      s = kvlSira(q, saat);
      isr = [];
      ipucu = false;
      yurudu = null;
      ciz();
    }
    function sec(k) {
      if (isr.length >= s.length) return;
      isr.push(k);
      ipucu = false;
      ciz();
    }
    const ter = (k, i) => (i < 0 ? '−' : '+') + par(s[k].v); // "+6", "−(−6)"
    // Yürüyen noktanın yeri: elemanın önündeki tel ya da (bittiyse) başlangıç köşesi
    const durak = (k) => {
      if (k >= s.length) return [KP.L, KP.B];
      const [x, y] = KY[s[k].yer];
      const [dx, dy] = D.VEK[s[k].yon];
      return [x - dx * 50, y - dy * 50];
    };
    function ciz() {
      const k = isr.length;
      const bitti = k >= s.length;
      const { L, R, T, B } = KP;
      let o = D.tel([[L, B], [L, T], [R, T], [R, B], [L, B]]);
      o += `<path class="k3-don" d="M${saat ? '196,150 A34,34 0 1 1 260,150' : '260,150 A34,34 0 1 0 196,150'}"/>`;
      o += D.ok(saat ? 260 : 196, 152, 'asagi', 'soluk') + D.yazi(228, 137, saat ? 'saat yönü' : 'ters yön', 'dv-k');
      s.forEach((x, i) => {
        const [cx, cy] = KY[x.yer];
        const dik = x.yer === 'sol' || x.yer === 'sag';
        const cls = i < k ? (isr[i] > 0 ? 'pa' : 'ak') : i === k ? 'simdi' : '';
        if (i === k) o += `<circle class="dv-hale" cx="${cx}" cy="${cy}" r="33"/>`;
        o += ciz1({ tip: x.tip, x: cx, y: cy, dik, kisa: x.kisa, yon: x.art }, cls);
        const deg = say(x.v) + ' V';
        const dis = x.yer === 'sol' ? -1 : 1;
        if (dik) o += D.yazi(cx + dis * 27, cy, deg, '', dis < 0 ? 'end' : 'start');
        else o += D.yazi(cx, x.yer === 'alt' ? cy + 29 : cy - 29, deg);
        // kutuplar: elemanın iki yanında; ipucu ilk görülen ucu halkaya alır
        const [ax, ay] = D.VEK[x.art];
        const yr = (z) => (dik ? [cx + dis * 15, cy + z * ay * 34] : [cx + z * ax * 36, x.yer === 'alt' ? cy - 15 : cy + 16]);
        const p = yr(1);
        const m = yr(-1);
        if (i === k && ipucu) o += `<circle class="k3-ipu" cx="${(x.ilk > 0 ? p : m)[0]}" cy="${(x.ilk > 0 ? p : m)[1]}" r="11"/>`;
        o += D.yazi(...p, '+', 'dv-pol') + D.yazi(...m, '−', 'dv-pol');
      });
      const n = durak(k);
      o += `<circle class="k3-bas" cx="${L}" cy="${B}" r="5"/>` + D.yazi(L - 8, B + 20, 'başlangıç', 'dv-k');
      o += `<circle class="k3-yur" cx="0" cy="0" r="8" style="transform:translate(${n[0]}px,${n[1]}px)"/>`;
      sol.innerHTML = D.svg(430, 262, o, `${q.ad} döngüsü, ${saat ? 'saat yönünde' : 'saat yönünün tersine'} dolaşma, ${k} eleman geçildi`);
      yuru(n);
      grafik(k);
      const top = isr.reduce((t, z, i) => t + z * s[i].v, 0);
      cip.innerHTML = '';
      isr.forEach((z, i) => {
        const b = dugme(cip, ter(i, z), () => {
          isr[i] = -isr[i];
          ciz();
          cip.querySelectorAll('button')[i].focus({ preventScroll: true });
        }, z > 0 ? 'inis' : 'cikis');
        b.setAttribute('aria-label', `${s[i].ad} terimi ${ter(i, z)}, işareti çevir`);
        b.title = s[i].ad + ': işareti çevirmek için bas';
      });
      if (!k) cip.append(el('span', 'viz-hint', 'Yazdığın terimler burada birikecek.'));
      else cip.append(el('span', 'k3-top', `= ${say(top)} V`));
      bA.disabled = bE.disabled = bI.disabled = bitti;
      bG.disabled = !k;
      ac.innerHTML = bitti ? son(top) : soru(k);
    }
    function yuru(n) {
      const m = sol.querySelector('.k3-yur');
      const e = yurudu;
      yurudu = n;
      if (!e || D.azalt() || !m.animate || (e[0] === n[0] && e[1] === n[1])) return;
      // köşeden dönerek yürü
      const { L, R, T, B } = KP;
      const ara = [e];
      if (e[0] !== n[0] && e[1] !== n[1]) {
        const dikte = e[0] === L || e[0] === R;
        ara.push(dikte ? [e[0], n[1]] : [n[0], e[1]]);
      }
      ara.push(n);
      if (ara.length === 3 && !((ara[1][0] === L || ara[1][0] === R) && (ara[1][1] === T || ara[1][1] === B))) ara.splice(1, 1);
      m.animate(ara.map((p) => ({ transform: `translate(${p[0]}px,${p[1]}px)` })), { duration: 420, easing: 'ease-in-out' });
    }
    function soru(k) {
      const x = s[k];
      return (
        `<p><b>${k + 1}. ${x.ad}.</b> Bu elemana <b>${UCAD[x.yon]}</b> giriyorsun. İlk karşına çıkan uçta hangi işaret var?${x.v < 0 ? ' Gerilimin değeri eksi. İşareti yine uca bakarak seç, eksi değer sonra parantezle yerine konur.' : ''}</p>` +
        (ipucu ? `<p class="k1-not">Halkaya alınan uç <b>${x.ilk > 0 ? '+' : '−'}</b>. Terim ${ter(k, x.ilk)} olur: ${x.ilk > 0 ? '+ uçtan − uca geçiyorsun, bu yazımda iniş artı sayılır.' : '− uçtan + uca geçiyorsun, bu yazımda çıkış eksi sayılır.'}</p>` : '')
      );
    }
    function son(top) {
      const y = s.filter((x, i) => isr[i] !== x.ilk);
      const den = `${isr.map((z, i) => ter(i, z)).join(' ').replace(/^\+/, '')} = ${say(top)}`;
      if (!y.length) return `<p class="k1-hukum ak">Toplam 0: KVL sağlandı</p><p class="k1-h">${den}</p><p>Yükseldiğin kadar indin ve başladığın noktaya aynı yükseklikte döndün. ${saat ? 'Şimdi “Ters yön”ü seç: her terimin işareti değişir, toplam yine 0 olur.' : 'Saat yönüyle karşılaştır: bütün işaretler ters, denklem aynı.'}</p>`;
      if (y.length === s.length) return `<p class="k1-hukum ak">Toplam 0, ama kural ters uygulanmış</p><p class="k1-h">${den}</p><p><b>Bütün</b> işaretleri ters yazdın. Bu, denklemin iki yanını −1 ile çarpmak demektir, bu yüzden denklem yine doğru. Tehlikeli olan, işaretlerin yalnız <b>bir kısmını</b> ters yazmaktır.</p>`;
      const sap = y.map((x) => `${x.ad}: 2 · ${say(Math.abs(x.v))} = ${say(2 * Math.abs(x.v))} V`).join('; ');
      return `<p class="k1-hukum pa">Toplam ${say(top)} V: sıfır değil</p><p class="k1-h">${den}</p><p>Başladığın noktaya döndün ama yüksekliğin farklı çıktı. Bu olamaz, ${y.length > 1 ? 'bazı işaretler' : 'bir işaret'} ters. ${y.map((x) => `<b>${x.ad}:</b> ${UCAD[x.yon]} girdin, ilk uç ${x.ilk > 0 ? '+' : '−'}.`).join(' ')}</p><p class="k1-not">Ters işaretli terim toplamı <b>kendi değerinin iki katı</b> kadar kaydırır. ${sap}. ${y.length > 1 ? 'Kaymalar işaretleriyle toplanır. ' : ''}Düzeltmek için yukarıdaki terimlerden ${y.length > 1 ? 'bunlara' : 'ona'} bas.</p>`;
    }
    function grafik(k) {
      const N = s.length;
      const h = [0];
      isr.forEach((z, i) => h.push(h[i] - z * s[i].v));
      const mx = Math.max(10, ...h.map(Math.abs), ...s.map((x) => Math.abs(x.v)));
      const alt = Math.min(0, ...h);
      const ustu = Math.max(0, ...h, alt < 0 ? 0 : mx);
      const x = (i) => 48 + (i * 350) / N;
      const y = (v) => 50 + ((ustu - v) * 150) / (ustu - Math.min(alt, ustu ? 0 : -mx) || 1);
      let o = `<path class="dv-iz" d="M40,${y(0)} H412"/>` + D.yazi(36, y(0), '0', 'dv-k', 'end') + D.tel([[40, 214], [40, 22]], 'ince') + D.ok(40, 20, 'yukari', 'soluk') + D.yazi(52, 14, 'yükseklik (V)', 'dv-k', 'start');
      s.forEach((e, i) => (o += D.yazi((x(i) + x(i + 1)) / 2, 238, e.kisa ? 'Eleman ' + e.kisa : say(e.v) + ' V', 'dv-k' + (i === k ? ' k3-koyu' : ''))));
      let p = `M${x(0)},${y(0)}`;
      isr.forEach((z, i) => {
        const w = x(i + 1) - x(i);
        p += ` L${x(i) + w * 0.3},${y(h[i])} L${x(i) + w * 0.7},${y(h[i + 1])} L${x(i + 1)},${y(h[i + 1])}`;
      });
      o += `<path class="dv-egri" d="${p}"/>`;
      h.forEach((v, i) => {
        if (i) o += i === N && v < 0 ? D.yazi(x(i) - 10, y(v) - 14, say(v), 'k3-koyu', 'end') : D.yazi(x(i) - 4, y(v) - 14, say(v), 'k3-koyu');
      });
      const f = h[h.length - 1];
      if (k >= N && f) o += `<path class="k3-sap" d="M${x(N)},${y(f)} V${y(0)}"/>` + D.yazi(418, 14, 'sapma ' + say(Math.abs(f)) + ' V', 'k3-kirmizi', 'end');
      o += `<circle class="dv-nok ${k >= N ? (f ? 'pa' : 'ak') : 'k3-sim'}" cx="${x(h.length - 1)}" cy="${y(f)}" r="6.5"/>`;
      gr.innerHTML = D.svg(430, 262, o, 'Yürürken yükseklik: ' + h.map((v) => say(v)).join(', ') + ' volt');
    }
    kur();
  };

  // ---------------------------------------------------------------- 5) hangi üç denklem yeter?
  // [kısa ad, tür, katsayılar, sağ taraf, yazılışı]
  const DEN = [
    { id: 'a', ad: 'KCL, a düğümü', k: [1, -1, -1], s: 0, y: 'I_1 − I_2 − I_3 = 0' },
    { id: 'alt', ad: 'KCL, alt düğüm', k: [-1, 1, 1], s: 0, y: '−I_1 + I_2 + I_3 = 0' },
    { id: 'g1', ad: 'KVL, göz 1', k: [8, 3, 0], s: 30, y: '8I_1 + 3I_2 = 30' },
    { id: 'g2', ad: 'KVL, göz 2', k: [0, -3, 6], s: 0, y: '−3I_2 + 6I_3 = 0' },
    { id: 'dis', ad: 'KVL, dış çerçeve', k: [8, 0, 6], s: 30, y: '8I_1 + 6I_3 = 30' },
  ];
  const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  // Üç denklem: {I: [..]} ya da bağımlıysa {neden, ornek: iki farklı çözüm}
  function denCoz(ids) {
    const d = ids.map((i) => DEN.find((x) => x.id === i));
    const A = d.map((x) => x.k);
    const D0 = det(A);
    if (Math.abs(D0) > 1e-9) return { I: [0, 1, 2].map((j) => det(A.map((r, i) => r.map((v, q) => (q === j ? d[i].s : v)))) / D0) };
    if (ids.includes('a') && ids.includes('alt')) {
      const u = ids.find((i) => i !== 'a' && i !== 'alt');
      return {
        neden: 'İki KCL aynı denklemdir: a düğümünün denklemini −1 ile çarpınca alt düğümünki çıkar. Bütün düğümlerde KCL yazmak yeni bilgi vermez, ' + `${M('n')} − 1` + ' tanesi yeter. Elinde aslında iki denklem var.',
        ornek: [[3, 2, 1], { g1: [3.75, 0, 3.75], g2: [6, 4, 2], dis: [3.75, 3.75, 0] }[u]],
      };
    }
    return {
      neden: 'Göz 1 ile göz 2’nin denklemlerini topla: 3<i class="dv-i">I</i><sub>2</sub> bir kez artı, bir kez eksi gelir ve kaybolur. Geriye 8<i class="dv-i">I</i><sub>1</sub> + 6<i class="dv-i">I</i><sub>3</sub> = 30, yani <b>dış çerçeve</b> kalır. Üçüncü denklem yeni bilgi değil. a düğümünü de hiç kullanmadın.',
      ornek: [[3, 2, 1], [3.75, 0, 0]],
    };
  }
  V.reg.denklemSec = function (host) {
    const c = kart(host, 'Soru 3.9 için üç denklem seçme', 'k3');
    let sec = [];
    let not = '';
    const [sol, sag] = iki(c);
    const li = el('div', 'k3-den-l');
    li.setAttribute('role', 'group');
    li.setAttribute('aria-label', 'Yazılabilecek denklemler');
    const r = el('div', 'viz-row k1-sat');
    c.append(li, r);
    const bt = DEN.map((d) => {
      const b = dugme(li, '', () => {
        if (sec.includes(d.id)) sec = sec.filter((x) => x !== d.id), (not = '');
        else if (sec.length === 3) not = 'Üç bilinmeyene üç denklem yeter. Önce seçtiklerinden birini çıkar.';
        else sec.push(d.id), (not = '');
        ciz();
      });
      b.innerHTML = `<span>${d.ad}</span><b>${D.html(d.y)}</b>`;
      return b;
    });
    dugme(r, 'Çözümdeki üçlü', () => ((sec = ['a', 'g1', 'g2']), (not = ''), ciz()), 'primary-soft');
    dugme(r, 'İki KCL ile dene', () => ((sec = ['a', 'alt', 'g1']), (not = ''), ciz()));
    dugme(r, 'Üç KVL ile dene', () => ((sec = ['g1', 'g2', 'dis']), (not = ''), ciz()));
    dugme(r, 'Seçimi temizle', () => ((sec = []), (not = ''), ciz()));
    function ciz() {
      const v = (i) => sec.includes(i);
      const s = sec.length === 3 ? denCoz(sec) : null;
      let o = '';
      if (v('g1')) o += '<rect class="k3-cam" x="74" y="60" width="122" height="137" rx="6"/>';
      if (v('g2')) o += '<rect class="k3-cam iki" x="224" y="60" width="122" height="137" rx="6"/>';
      if (v('a')) o += boya([[172, 45], [360, 45]], 'd1') + boya([[210, 45], [210, 94]], 'd1');
      if (v('alt')) o += boya([[60, 205], [360, 205]], 'd2');
      o += D.tel([[60, 45], [360, 45], [360, 205], [60, 205], [60, 45]]) + D.tel([[210, 45], [210, 205]]);
      if (s && s.I) o += D.yuk([[60, 205], [60, 45], [210, 45]], 34) + D.yuk([[210, 45], [210, 205]], 26) + D.yuk([[210, 45], [360, 45], [360, 205], [210, 205]], 17);
      if (v('dis')) o += '<rect class="k3-dis var" x="47" y="32" width="326" height="186" rx="8"/>';
      o += D.kaynak(60, 125, 'V', 'yukari', { cls: 'dolu' }) + D.yazi(36, 125, '30 V', '', 'end');
      o += D.direnc(120, 45, {}) + D.yazi(120, 18, '8 Ω');
      o += D.direnc(210, 135, { dik: true }) + D.yazi(226, 135, '3 Ω', '', 'start');
      o += D.direnc(360, 125, { dik: true }) + D.yazi(382, 125, '6 Ω', '', 'start');
      o += D.dugum(210, 45) + D.dugum(210, 205) + D.yazi(210, 18, 'a', 'k3-ad d1') + D.yazi(210, 232, 'alt', 'k3-ad d2');
      const iy = (k) => (s && s.I ? ` = ${say(s.I[k])} A` : '');
      o += D.ok(172, 45, 'sag') + D.yazi(172, 66, 'I_1' + iy(0), 'dv-akim') + D.ok(210, 92, 'asagi') + D.yazi(224, 92, 'I_2' + iy(1), 'dv-akim', 'start') + D.ok(290, 45, 'sag') + D.yazi(290, 66, 'I_3' + iy(2), 'dv-akim');
      o += D.yazi(118, 160, 'göz 1', 'dv-k') + D.yazi(292, 160, 'göz 2', 'dv-k');
      sol.innerHTML = D.svg(424, 246, o, 'Soru 3.9 devresi: 30 V, 8 Ω, 3 Ω ve 6 Ω' + (s && s.I ? `, akımlar ${s.I.map((x) => say(x)).join(', ')} A` : ''));
      DEN.forEach((d, k) => {
        bt[k].classList.toggle('on', v(d.id));
        bt[k].setAttribute('aria-pressed', v(d.id));
      });
      let t;
      if (!sec.length) t = '<p>Bilinmeyen üç akım var: <i class="dv-i">I</i><sub>1</sub>, <i class="dv-i">I</i><sub>2</sub>, <i class="dv-i">I</i><sub>3</sub>. Aşağıdaki beş denklemden <b>üç tanesini</b> seç. Beşi de doğru, ama her üçlü çözüme yetmez.</p>';
      else if (!s) t = `<p><b>${sec.length} denklem seçtin, 3 bilinmeyen var.</b> Bu kadarı akımları tek bir değere indirmez. ${3 - sec.length} denklem daha seç.</p>`;
      else if (s.I) {
        const kal = DEN.filter((d) => !v(d.id));
        const kos = (d) => {
          const p = d.k.map((q, i) => [q, s.I[i]]).filter(([q]) => q);
          return p.map(([q, x], i) => (q < 0 ? (i ? ' − ' : '−') : i ? ' + ' : '') + (Math.abs(q) === 1 ? '' : Math.abs(q) + '·') + say(x)).join('') + ` = ${d.s}`;
        };
        t =
          `<p class="k1-hukum ak">Üçü bağımsız: tek çözüm var</p><p class="k1-h"><i class="dv-i">I</i><sub>1</sub> = ${say(s.I[0])} A, <i class="dv-i">I</i><sub>2</sub> = ${say(s.I[1])} A, <i class="dv-i">I</i><sub>3</sub> = ${say(s.I[2])} A</p>` +
          `<p>${v('dis') ? 'Göz yerine dış çerçeveyi kullandın. Olur: önemli olan denklemlerin birbirinden türetilememesi.' : `Bir KCL ve iki göz: ${M('n')} − 1 = 1 ve ${M('l')} = 2 kuralının verdiği seçim.`}</p>` +
          `<p class="k1-kck">Kullanmadıkların sağlama olur: ${kal.map((d) => `${d.ad}: ${kos(d)} ✓`).join('; ')}.</p>`;
      } else {
        const yz = (z) => `(${z.map((x) => say(x)).join('; ')})`;
        t = `<p class="k1-hukum pa">Yetmedi: denklemlerden biri fazlalık</p><p>${s.neden}</p><p class="k1-not">Kanıtı: (<i class="dv-i">I</i><sub>1</sub>; <i class="dv-i">I</i><sub>2</sub>; <i class="dv-i">I</i><sub>3</sub>) = ${yz(s.ornek[0])} A de, ${yz(s.ornek[1])} A de seçtiğin üç denklemi sağlıyor. Hangisinin gerçek olduğunu bu üçlü söyleyemez.</p>`;
      }
      sag.innerHTML = t + (not ? `<p class="k1-not">${not}</p>` : '');
    }
    ciz();
  };

  V.k3 = { DAL, kurDurum, TOPO, kclHesap, kclIsaret, KVL, kvlSira, DEN, denCoz }; // tex/dogrula/konu03.py bunları okur
})();

/* Konu 4 arayüzleri: seriParalel, gerilimBolucu, akimBolucu, rabIndirge, geriyeCoz */
(function () {
  'use strict';
  const V = window.BZV;
  const D = V.D;
  const el = V.el;
  const { kart, kaydir, secim, dugme, canli, html } = D;
  // 1'den küçükler üç, ötekiler iki basamak
  const say = (x) => D.say(x, Math.abs(x) < 1 ? 3 : 2);
  // Yuvarlandıysa ≈, tamsa =
  const es = (x) => (Math.abs(x - +x.toFixed(Math.abs(x) < 1 ? 3 : 2)) < 1e-9 ? '= ' : '≈ ') + say(x);
  const par = (a, b) => (a * b) / (a + b);
  const kes = (u, a) => `<span class="k4-kes"><span>${u}</span><span>${a}</span></span>`;
  const nok = (p) => p.map((q) => q.join(',')).join(' ');
  const boya = (p, k) => `<polyline class="k4-boya d${k}" points="${nok(p)}"/>`;
  const uc = (x, y) => `<circle class="k4-uc" cx="${x}" cy="${y}" r="4"/>`;
  const dir = (e, cls) => (e.don ? `<g transform="rotate(${e.don} ${e.x} ${e.y})">` : '<g>') + D.direnc(e.x, e.y, { dik: e.dik, cls }) + '</g>';
  const iki = (c) => {
    const g = el('div', 'k1-iki');
    const sol = el('div', 'viz-stage k1-sahne');
    const sag = canli();
    g.append(sol, sag);
    c.append(g);
    return [sol, sag];
  };
  const hiz = (I) => (I > 0.004 ? 8 + 3.2 * Math.min(18, I) : 0);

  // Seri mi, paralel mi? el: [{ad, u:[düğüm, düğüm]}], uc: dışarı açılan düğümler. Karar yalnız düğümlerden çıkar.
  function karar(els, ucu, i, j) {
    const [a, b] = [els[i].u, els[j].u];
    const ortak = a.filter((k) => b.includes(k));
    if (ortak.length === 2) return { tur: 'paralel', ortak, baska: [], uca: false };
    if (!ortak.length) return { tur: 'yok', ortak, baska: [], uca: false };
    const k = ortak[0];
    const baska = els.filter((e, n) => n !== i && n !== j && e.u.includes(k)).map((e) => e.ad);
    const uca = ucu.includes(k);
    return { tur: baska.length || uca ? 'yok' : 'seri', ortak, baska, uca };
  }
  const HUK = { seri: 'Seri', paralel: 'Paralel', yok: 'İkisi de değil' };
  const ve = (l) => (l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' ve ' + l[l.length - 1]);
  function neden(els, ucu, i, j) {
    const k = karar(els, ucu, i, j);
    const ad = (n) => `<b>${html(els[n].ad)}</b>`;
    const iv = `${ad(i)} uçları: ${els[i].u.join(' ve ')}. ${ad(j)} uçları: ${els[j].u.join(' ve ')}. `;
    if (k.tur === 'paralel') return iv + `İki uç da aynı: <b>aynı iki düğüm arasındalar</b>. Bu yüzden gerilimleri de aynıdır.`;
    if (k.tur === 'seri') return iv + `Tek ortak düğüm ${k.ortak[0]} ve orada <b>başka hiçbir şey yok</b>. Birinden geçen akım öbüründen de geçmek zorunda.`;
    if (!k.ortak.length) return iv + 'Ortak düğümleri bile yok.';
    const kim = [k.baska.length ? `${ve(k.baska.map(html))} de bağlı` : '', k.uca ? 'devre dışarı açılıyor' : ''].filter(Boolean).join(', ayrıca ');
    return iv + `Yalnız ${k.ortak[0]} ortak, öbür uçlar farklı: paralel değil. Üstelik ${k.ortak[0]} düğümünde ${kim}. <b>Akım orada bölünebilir</b>: seri de değil.`;
  }

  // ---------------------------------------------------------------- 1) seri mi, paralel mi?
  // tel: düğüm → teller; ad: düğüm adının yeri; uc: dışarı açılan uçların yeri
  const DEV = {
    halka: {
      tel: { a: [[[60, 102], [60, 45], [177, 45]]], b: [[[223, 45], [340, 45], [340, 102]]], c: [[[340, 148], [340, 205], [223, 205]]], d: [[[177, 205], [60, 205], [60, 148]]] },
      ad: { a: [60, 22], b: [340, 22], c: [340, 228], d: [60, 228] },
      el: [{ ad: 'V', tip: 'V', yon: 'yukari', x: 60, y: 125, u: ['a', 'd'], e: [34, 125, 'end'] }, { ad: 'R_1', x: 200, y: 45, u: ['a', 'b'], e: [200, 22] }, { ad: 'R_2', dik: true, x: 340, y: 125, u: ['b', 'c'], e: [356, 125, 'start'] }, { ad: 'R_3', x: 200, y: 205, u: ['c', 'd'], e: [200, 229] }],
    },
    merdiven: {
      tel: { a: [[[60, 102], [60, 45], [107, 45]]], b: [[[153, 45], [247, 45]], [[200, 45], [200, 102]]], c: [[[293, 45], [340, 45], [340, 102]]], d: [[[60, 148], [60, 205], [340, 205], [340, 148]], [[200, 205], [200, 148]]] },
      ad: { a: [60, 22], b: [200, 22], c: [340, 22], d: [200, 228] },
      dug: [[200, 45], [200, 205]],
      el: [{ ad: 'V', tip: 'V', yon: 'yukari', x: 60, y: 125, u: ['a', 'd'], e: [34, 125, 'end'] }, { ad: 'R_1', x: 130, y: 45, u: ['a', 'b'], e: [130, 22] }, { ad: 'R_2', dik: true, x: 200, y: 125, u: ['b', 'd'], e: [216, 125, 'start'] }, { ad: 'R_3', x: 270, y: 45, u: ['b', 'c'], e: [270, 22] }, { ad: 'R_4', dik: true, x: 340, y: 125, u: ['c', 'd'], e: [356, 125, 'start'] }],
    },
    capraz: {
      tel: { A: [[[30, 45], [350, 45], [350, 102]], [[110, 45], [110, 102]], [[170, 45], [207.8, 105.5]]], B: [[[30, 205], [350, 205], [350, 148]], [[110, 205], [110, 148]], [[270, 205], [232.2, 144.5]]] },
      ad: { A: [12, 45], B: [12, 205] },
      uc: { A: [30, 45], B: [30, 205] },
      dug: [[110, 45], [170, 45], [110, 205], [270, 205]],
      el: [{ ad: 'R_1', dik: true, x: 110, y: 125, u: ['A', 'B'], e: [94, 125, 'end'] }, { ad: 'R_2', don: 58, x: 220, y: 125, u: ['A', 'B'], e: [243, 116, 'start'] }, { ad: 'R_3', dik: true, x: 350, y: 125, u: ['A', 'B'], e: [366, 125, 'start'] }],
    },
    dolasan: {
      tel: { A: [[[40, 110], [127, 110]], [[80, 110], [80, 45], [340, 45], [340, 110], [293, 110]]], B: [[[173, 110], [247, 110]], [[210, 110], [210, 195]]] },
      ad: { A: [22, 110], B: [210, 215] },
      uc: { A: [40, 110], B: [210, 195] },
      dug: [[80, 110], [210, 110]],
      el: [{ ad: 'R_1', x: 150, y: 110, u: ['A', 'B'], e: [150, 136] }, { ad: 'R_2', x: 270, y: 110, u: ['B', 'A'], e: [270, 136] }],
    },
    ucluk: {
      tel: { A: [[[40, 85], [107, 85]]], C: [[[153, 85], [267, 85]], [[210, 85], [210, 180]]], B: [[[313, 85], [380, 85]]] },
      ad: { A: [22, 85], C: [210, 202], B: [397, 85] },
      uc: { A: [40, 85], C: [210, 180], B: [380, 85] },
      dug: [[210, 85]],
      el: [{ ad: 'R_1', x: 130, y: 85, u: ['A', 'C'], e: [130, 60] }, { ad: 'R_2', x: 290, y: 85, u: ['C', 'B'], e: [290, 60] }],
    },
    kaynakli: {
      tel: { a: [[[80, 102], [80, 45], [320, 45], [320, 102]], [[200, 45], [200, 102]]], b: [[[80, 148], [80, 205], [320, 205], [320, 148]], [[200, 205], [200, 148]]] },
      ad: { a: [140, 22], b: [140, 228] },
      dug: [[200, 45], [200, 205]],
      el: [{ ad: 'R_1', dik: true, x: 80, y: 125, u: ['a', 'b'], e: [64, 125, 'end'] }, { ad: 'I', tip: 'I', yon: 'yukari', x: 200, y: 125, u: ['a', 'b'], e: [228, 125, 'start'] }, { ad: 'R_2', dik: true, x: 320, y: 125, u: ['a', 'b'], e: [336, 125, 'start'] }],
    },
    kopru: {
      tel: { a: [[[60, 102], [60, 35], [240, 35], [211.3, 63.7]], [[240, 35], [268.7, 63.7]]], b: [[[178.7, 96.3], [150, 125], [178.7, 153.7]], [[150, 125], [217, 125]]], c: [[[301.3, 96.3], [330, 125], [301.3, 153.7]], [[330, 125], [263, 125]]], d: [[[60, 148], [60, 215], [240, 215], [211.3, 186.3]], [[240, 215], [268.7, 186.3]]] },
      ad: { a: [240, 14], b: [134, 125], c: [346, 125], d: [240, 236] },
      dug: [[240, 35], [150, 125], [330, 125], [240, 215]],
      el: [{ ad: 'V', tip: 'V', yon: 'yukari', x: 60, y: 125, u: ['a', 'd'], e: [34, 125, 'end'] }, { ad: 'R_1', don: 135, x: 195, y: 80, u: ['a', 'b'], e: [176, 66, 'end'] }, { ad: 'R_2', don: 45, x: 285, y: 80, u: ['a', 'c'], e: [304, 66, 'start'] }, { ad: 'R_3', don: 45, x: 195, y: 170, u: ['b', 'd'], e: [176, 186, 'end'] }, { ad: 'R_4', don: 135, x: 285, y: 170, u: ['c', 'd'], e: [304, 186, 'start'] }, { ad: 'R_5', x: 240, y: 125, u: ['b', 'c'], e: [240, 104] }],
    },
  };
  // [devre, iki direncin sırası, tuzak notu]
  const SPS = [
    ['halka', 1, 2, 'Biri yatay, biri dikey. Köşe yalnız telin dönmesidir.'],
    ['capraz', 1, 2, 'Çapraz çizilmiş olması bir şey değiştirmez.'],
    ['merdiven', 1, 2, 'Biri kaynağa yakın diye hemen toplama: aradaki noktaya bak.'],
    ['merdiven', 3, 4, 'Köşede nokta yok, çünkü orada üçüncü bir eleman yok.'],
    ['dolasan', 0, 1, 'Aynı çizgi üzerinde duruyorlar, ama üstten dolaşan tel iki dış ucu birleştiriyor.'],
    ['ucluk', 0, 1, 'C ucuna henüz bir şey bağlı değil, ama bağlanabilir. Uçları olan devrede o düğümü yok edemezsin.'],
    ['kaynakli', 0, 2, 'Aralarında bir kaynak duruyor. Düğümler aynı olduğu için bu önemli değil.'],
    ['merdiven', 2, 4, 'Alt uçları ortak. Paralel için üst uçların da ortak olması gerekirdi.'],
    ['kopru', 1, 2, 'Köprüde hiçbir direnç çifti birleşmez (Konu 5’te yıldız–üçgen ile çözülür).'],
  ];
  V.reg.seriParalel = function (host) {
    const c = kart(host, 'İki direnç seri mi, paralel mi?', 'k4');
    let n = 0;
    let cev = null;
    let renk = false;
    const kay = SPS.map(() => null); // ilk cevaplar
    const ust = el('div', 'k1-bas');
    const soru = el('b', '');
    const puan = el('span', 'k1-puan');
    ust.append(soru, puan);
    c.append(ust);
    const [sol, ac] = iki(c);
    const r = el('div', 'viz-row k1-sat');
    const r2 = el('div', 'viz-row k1-sat');
    c.append(r, r2);
    const bt = Object.entries(HUK).map(([k, t]) => [k, dugme(r, t, () => cevap(k), 'primary-soft')]);
    const bR = dugme(r2, 'Düğümleri boya', () => ((renk = !renk), ciz()));
    dugme(r2, 'Önceki', () => git(n - 1));
    dugme(r2, 'Sonraki soru', () => git(n + 1), 'primary');
    function git(k) {
      n = (k + SPS.length) % SPS.length;
      cev = null;
      renk = false;
      ciz();
    }
    function cevap(k) {
      cev = k;
      if (!kay[n]) kay[n] = k;
      ciz();
    }
    function ciz() {
      const [k, i, j, not] = SPS[n];
      const q = DEV[k];
      const ucu = Object.keys(q.uc || {});
      const dogru = karar(q.el, ucu, i, j).tur;
      const ilg = [...new Set([...q.el[i].u, ...q.el[j].u])]; // renklenecek düğümler
      const acik = cev || renk;
      let o = '';
      if (acik) ilg.forEach((d, m) => q.tel[d].forEach((p) => (o += boya(p, m))));
      Object.values(q.tel).forEach((t) => t.forEach((p) => (o += D.tel(p))));
      (q.dug || []).forEach((p) => (o += D.dugum(...p)));
      Object.values(q.uc || {}).forEach((p) => (o += uc(...p)));
      q.el.forEach((e, m) => {
        const s = m === i || m === j;
        o += e.tip ? D.kaynak(e.x, e.y, e.tip, e.yon, { cls: 'dolu' }) : dir(e, s ? 'k4-parla' : '');
        o += D.yazi(e.e[0], e.e[1], e.ad, s ? 'k4-koyu' : '', e.e[2]);
      });
      Object.entries(q.ad).forEach(([d, p]) => (acik || ucu.includes(d) ? (o += D.yazi(p[0], p[1], d, 'k4-ad' + (acik && ilg.includes(d) ? ' d' + ilg.indexOf(d) : ''))) : 0));
      sol.innerHTML = D.svg(410, 246, o, `Devrede ${q.el[i].ad.replace('_', '')} ile ${q.el[j].ad.replace('_', '')} parlıyor`);
      soru.innerHTML = `Soru ${n + 1} / ${SPS.length}: ${html(q.el[i].ad)} ile ${html(q.el[j].ad)}`;
      const ok = kay.filter((x, m) => x && x === karar(DEV[SPS[m][0]].el, Object.keys(DEV[SPS[m][0]].uc || {}), SPS[m][1], SPS[m][2]).tur).length;
      puan.textContent = `İlk denemede doğru: ${ok} / ${kay.filter(Boolean).length}`;
      bR.classList.toggle('on', renk);
      bR.setAttribute('aria-pressed', renk);
      bt.forEach(([t, b]) => {
        b.classList.toggle('on', cev === t);
        b.setAttribute('aria-pressed', cev === t);
      });
      ac.innerHTML = !cev
        ? `<p>Parlayan iki direnç <b>şu anda</b> seri mi, paralel mi, ikisi de değil mi?</p><p>Önce paralel testi: iki uç da ortak mı? Sonra seri testi: tek ortak düğümde başka bir şey var mı?</p>${renk ? '<p class="k1-not">Her renk bir düğüm. Şimdi her direncin iki ucunun rengini oku.</p>' : ''}`
        : `<p class="k1-hukum ${cev === dogru ? 'ak' : 'pa'}">${cev === dogru ? 'Doğru: ' + HUK[dogru] : `Yanlış. Doğrusu: ${HUK[dogru]}`}</p><p>${neden(q.el, ucu, i, j)}</p><p class="k1-not">${not}</p>`;
    }
    ciz();
  };

  // ---------------------------------------------------------------- 2) gerilim bölücü
  function gerBol(Vs, R1, R2, RL) {
    const Ra = RL == null ? R2 : par(R2, RL);
    const I = Vs / (R1 + Ra);
    const V2 = Ra * I;
    return { Ra, I, V1: R1 * I, V2, P2: (V2 * V2) / R2, V2bos: (R2 / (R1 + R2)) * Vs };
  }
  const HAZIR = { 'Soru 4.1 (I)': [9, 90, 30], 'Soru 4.1 (II)': [9, 15, 30], 'İkiz 4.1, 60 kΩ': [12, 60, 20], 'İkiz 4.1, 10 kΩ': [12, 10, 20] };
  V.reg.gerilimBolucu = function (host) {
    const c = kart(host, 'Ayarlanabilir gerilim bölücü', 'k4');
    let s = { Vs: 9, R1: 90, R2: 30, RL: 30 };
    let yuk = false;
    let not = '';
    const [sol, ac] = iki(c);
    const kon = el('div', 'k1-kaylar');
    const r = el('div', 'viz-row k1-sat');
    const r2 = el('div', 'viz-row k1-sat');
    c.append(kon, r, r2);
    const h = (z) => gerBol(z.Vs, z.R1, z.R2, yuk ? z.RL : null);
    const kd = {};
    const yon = (a, b) => (b > a + 1e-9 ? 'büyüdü' : b < a - 1e-9 ? 'küçüldü' : 'aynı kaldı');
    const oyna = (k) => (v) => {
      const e = h(s);
      const eski = s[k];
      s[k] = v;
      const y = h(s);
      const ad = { Vs: 'Kaynak gerilimi', R1: html('R_1'), R2: html('R_2'), RL: html('R_L') }[k];
      if (k === 'Vs') not = `${ad} ${yon(eski, v)}. Akım da aynı oranda ${yon(e.I, y.I)}. <b>Paylar değişmedi</b>: ${html('R_2')} tarafı yine kaynağın %${say((100 * y.Ra) / (s.R1 + y.Ra))} kadarını alıyor.`;
      else if (k === 'R1') not = `${ad} ${yon(eski, v)} → toplam direnç ${yon(eski, v)} → akım ${yon(e.I, y.I)}. Alttaki direnç aynı kaldığı için ${html('V_2')} de ${yon(e.V2, y.V2)}, ${html('R_2')}’nin gücü de.`;
      else not = `${ad} ${yon(eski, v)}. Alt tarafın direnci ${yon(e.Ra, y.Ra)}, kaynaktan aldığı pay da: ${html('V_2')} ${yon(e.V2, y.V2)}. Akım ${yon(e.I, y.I)}.`;
      ciz();
    };
    const kO = (v) => say(v) + ' kΩ';
    kd.Vs = kaydir(kon, 'Kaynak', { min: 1, max: 24, val: 9, yaz: (v) => say(v) + ' V' }, oyna('Vs'));
    kd.R1 = kaydir(kon, 'R₁', { min: 0, max: 120, step: 5, val: 90, yaz: kO }, oyna('R1'));
    kd.R2 = kaydir(kon, 'R₂', { min: 5, max: 60, step: 5, val: 30, yaz: kO }, oyna('R2'));
    kd.RL = kaydir(kon, 'Yük', { min: 5, max: 120, step: 5, val: 30, yaz: kO }, oyna('RL'));
    Object.entries(HAZIR).forEach(([ad, [a, b, d]]) =>
      dugme(r, ad, () => {
        Object.assign(s, { Vs: a, R1: b, R2: d });
        ['Vs', 'R1', 'R2'].forEach((k) => kd[k].set(s[k]));
        yuk = false;
        not = 'Sorudaki değerler yüklendi, yük çıkarıldı.';
        ciz();
      })
    );
    const bY = dugme(r2, '', () => {
      yuk = !yuk;
      const y = h(s);
      not = yuk
        ? `Yük ${html('R_2')}’ye <b>paralel</b> bağlandı. Alt tarafın direnci ${say(s.R2)} kΩ’dan ${say(y.Ra)} kΩ’a indi, bu yüzden payı da küçüldü. ${html('R_1')} ile ${html('R_2')} artık seri değil.`
        : 'Yük çıkarıldı. Yine tek akım var, iki direnç seri.';
      ciz();
    }, 'primary');
    function ciz() {
      const y = h(s);
      const X = 150;
      const XL = 232;
      let o = D.tel([[50, 45], [X, 45], [X, 215], [50, 215], [50, 45]]);
      if (yuk) o += D.tel([[X, 130], [XL, 130], [XL, 215], [X, 215]]);
      o += D.yuk([[50, 215], [50, 45], [X, 45], [X, 130]], hiz(y.I * 12));
      if (yuk) o += D.yuk([[X, 130], [XL, 130], [XL, 215], [X, 215]], hiz((12 * y.V2) / s.RL));
      o += D.yuk([[X, 130], [X, 215]], hiz((12 * y.V2) / s.R2)) + D.yuk([[X, 215], [50, 215]], hiz(y.I * 12));
      o += D.kaynak(50, 130, 'V', 'yukari', { cls: 'dolu' }) + D.yazi(24, 100, say(s.Vs) + ' V', '');
      o += D.ok(100, 45, 'sag') + D.yazi(100, 22, `I ${es(y.I)} mA`, 'dv-akim');
      if (s.R1) o += D.direnc(X, 88, { dik: true, cls: 'k4-r1' }) + D.yazi(X - 16, 88, say(s.R1) + ' kΩ', '', 'end');
      else o += D.yazi(X - 10, 88, '0: düz tel', 'dv-k', 'end');
      o += D.direnc(X, 176, { dik: true, cls: 'k4-r2' }) + D.yazi(X - 16, 176, say(s.R2) + ' kΩ', '', 'end');
      if (yuk) o += D.direnc(XL, 176, { dik: true, cls: 'k4-r2' }) + D.yazi(XL - 14, 176, say(s.RL) + ' kΩ', '', 'end') + D.dugum(X, 130) + D.dugum(X, 215);
      // gerilim sütunu: bütün boy kaynağın gerilimi
      const [ST, SB, SX] = [45, 215, 292];
      const yb = SB - ((SB - ST) * y.V2) / s.Vs;
      o += `<rect class="k4-s1" x="${SX}" y="${ST}" width="34" height="${Math.max(0, yb - ST).toFixed(1)}"/><rect class="k4-s2" x="${SX}" y="${yb.toFixed(1)}" width="34" height="${(SB - yb).toFixed(1)}"/>`;
      o += `<rect class="k4-sc" x="${SX}" y="${ST}" width="34" height="${SB - ST}"/>`;
      let y1 = (ST + yb) / 2;
      let y2 = (yb + SB) / 2;
      y1 = Math.min(y1, y2 - 22);
      if (y1 < ST) (y1 = ST), (y2 = Math.max(y2, ST + 22));
      o += D.yazi(SX + 42, y1, `V_1 ${es(y.V1)} V`, 'k4-koyu', 'start') + D.yazi(SX + 42, y2, `V_2 ${es(y.V2)} V`, 'k4-koyu', 'start');
      o += D.yazi(SX + 17, 26, `toplam ${say(s.Vs)} V`, 'dv-k');
      sol.innerHTML = D.svg(440, 236, o, `Gerilim bölücü: ${say(s.Vs)} V, ${say(s.R1)} ve ${say(s.R2)} kΩ${yuk ? ', yük ' + say(s.RL) + ' kΩ' : ''}; V2 ${say(y.V2)} V`);
      const ra = say(y.Ra);
      ac.innerHTML =
        (yuk ? `<p class="k1-h"><b>Önce birleştir:</b> ${say(s.R2)} ∥ ${say(s.RL)} ${es(y.Ra)} kΩ</p>` : '') +
        `<p class="k1-h">${html('V_2')} = ${kes(ra, `${say(s.R1)} + ${ra}`)} · ${say(s.Vs)} <b>${es(y.V2)} V</b></p>` +
        `<p class="k1-h">${html('P_2')} = ${kes('V<sub>2</sub>²', 'R<sub>2</sub>')} <b>${es(y.P2)} mW</b></p>` +
        (yuk ? `<p>Yük yokken ${html('V_2')} ${es(y.V2bos)} V olurdu. ${s.R1 ? `Yük bağlanınca ${say(y.V2bos - y.V2)} V düştü.` : `${html('R_1')} = 0 olduğu için düşme yok: alt uçlar doğrudan kaynağa bağlı.`}</p>` : '') +
        (s.R1 === 0 && !yuk ? `<p>${html('R_1')} düz tel oldu. Üzerinde gerilim yok, ${html('R_2')} kaynağın tamamını alıyor.</p>` : '') +
        (not ? `<p class="k1-not">${not}</p>` : `<p class="k1-not">Kaydırıcılardan birini oynat. ${html('R_1')}’i küçültmek ${html('V_2')}’yi büyütür mü, küçültür mü? Önce tahmin et.</p>`);
      bY.textContent = yuk ? 'Yükü çıkar' : 'Yük bağla';
      kd.RL.el.hidden = !yuk;
    }
    ciz();
  };

  // ---------------------------------------------------------------- 3) akım bölücü
  // kol: {R, d}; d: 'n' normal, 'k' kısa devre, 'a' açık (kopuk)
  function akimBol(i, kol) {
    const kisa = kol.filter((k) => k.d === 'k').length;
    if (kol.every((k) => k.d === 'a')) return { hal: 'yolYok', I: kol.map(() => 0), V: null, G: 0 };
    if (kisa) return { hal: kisa > 1 ? 'cokKisa' : 'kisa', I: kol.map((k) => (k.d === 'k' ? (kisa > 1 ? null : i) : 0)), V: 0, G: null };
    const g = kol.map((k) => (k.d === 'a' ? 0 : 1 / k.R));
    const G = g.reduce((a, b) => a + b, 0);
    return { hal: 'n', I: g.map((x) => (x / G) * i), V: i / G, G };
  }
  V.reg.akimBolucu = function (host) {
    const c = kart(host, 'Akım bölücü: iki ya da üç paralel kol', 'k4');
    let i = 9;
    let uclu = false;
    const kol = [{ R: 3, d: 'n' }, { R: 6, d: 'n' }, { R: 6, d: 'n' }];
    let not = '';
    const [sol, ac] = iki(c);
    const tb = el('div', 'k4-kay');
    const kon = el('div', 'k4-kol');
    const r = el('div', 'viz-row k1-sat');
    c.append(tb, kon, r);
    const g0 = el('div', 'k4-kutu');
    kon.append(g0);
    const ki = kaydir(g0, 'Kaynak i', { min: 1, max: 30, val: 9, yaz: (v) => say(v) + ' mA' }, (v) => {
      i = v;
      not = 'Yalnız kaynak değişti. Her kolun <b>payı</b> aynı, akımı aynı oranda değişti.';
      ciz();
    });
    const alt = '₁₂₃';
    const but = [];
    const ks = kol.map((k, n) => {
      const g = el('div', 'k4-kutu');
      kon.append(g);
      k.kutu = g;
      const s = kaydir(g, 'R' + alt[n], { min: 1, max: 24, val: k.R, yaz: (v) => say(v) + ' kΩ' }, (v) => {
        const once = k.R;
        k.R = v;
        not = k.d === 'n' ? `${html('R_' + (n + 1))} ${v > once ? 'büyüdü: bu yol zorlaştı, akım öbür kola kaydı' : 'küçüldü: bu yol kolaylaştı, akımı üstüne çekti'}. Kolların toplamı yine ${say(i)} mA.` : `${html('R_' + (n + 1))} değişti ama ${k.d === 'k' ? 'uçları telle birleşik' : 'kol kopuk'}: içinden akım geçmediği için hiçbir şey değişmedi.`;
        ciz();
      });
      const hal = (d) => {
        k.d = k.d === d ? 'n' : d;
        not = k.d === 'n' ? `${n + 1}. kol normale döndü.` : '';
        ciz();
      };
      but.push([dugme(g, 'Kısa devre et', () => hal('k')), dugme(g, 'Kolu kopar', () => hal('a'))]);
      return s;
    });
    const yukle = (a, l, t) => {
      i = a;
      ki.set(a);
      uclu = l.length > 2;
      kol.forEach((k) => (k.d = 'n'));
      l.forEach((R, n) => {
        kol[n].R = R;
        ks[n].set(R);
      });
      not = t;
      ciz();
    };
    const b3 = dugme(r, '', () => {
      uclu = !uclu;
      not = uclu ? 'Üçüncü yol açıldı. Eşdeğer direnç küçüldü, ortak gerilim düştü. Eski kolların ikisi de akım kaybetti.' : 'Üçüncü kol çıkarıldı. Akım yine iki kola bölünüyor.';
      ciz();
    }, 'primary');
    dugme(r, 'Soru 4.3', () => yukle(30, [9, 18], 'Soru 4.3’ün indirgenmiş devresi: 9 kΩ ile (6 + 12) kΩ.'));
    dugme(r, 'Üç kollu örnek', () => yukle(8, [2, 4, 4], 'Metindeki örnek: 8 mA, 2, 4 ve 4 kΩ.'));
    dugme(r, 'Ek 5', () => yukle(12, [2, 3, 6], 'Ek 5’teki değerler.'));
    dugme(r, 'Baştan', () => yukle(9, [3, 6], ''));
    function ciz() {
      const k = uclu ? kol : kol.slice(0, 2);
      const h = akimBol(i, k);
      const X = uclu ? [130, 240, 350] : [170, 310];
      const son = X[X.length - 1];
      const [T, B] = [48, 215];
      let o = D.tel([[50, T], [son, T]]) + D.tel([[50, B], [son, B]]) + D.tel([[50, T], [50, B]]);
      const top = (n) => h.I.slice(n).reduce((a, b) => a + (b || 0), 0);
      if (h.hal !== 'yolYok') {
        const t = h.hal === 'cokKisa' ? null : top;
        o += D.yuk([[50, B], [50, T], [X[0], T]], hiz(i));
        if (t) for (let n = 1; n < X.length; n++) o += D.yuk([[X[n - 1], T], [X[n], T]], hiz(t(n))) + D.yuk([[X[n], B], [X[n - 1], B]], hiz(t(n)));
        o += D.yuk([[X[0], B], [50, B]], hiz(i));
      }
      k.forEach((z, n) => {
        const x = X[n];
        const I = h.I[n];
        const g = h.hal === 'cokKisa' && z.d === 'k' ? '?' : say(I);
        if (z.d === 'a') o += D.tel([[x, T], [x, 88]]) + D.tel([[x - 14, 82], [x, 100], [x, B]]) + `<path class="k4-kop" d="M${x - 6},${88} l12,12 M${x + 6},${88} l-12,12" transform="translate(-30,0)"/>`;
        else o += D.tel([[x, T], [x, B]]);
        if (z.d === 'k') o += `<polyline class="k4-kisa" points="${nok([[x, 106], [x - 26, 106], [x - 26, 190], [x, 190]])}"/>` + D.dugum(x, 106) + D.dugum(x, 190);
        if (I) o += z.d === 'k' ? D.yuk([[x, T], [x, 106], [x - 26, 106], [x - 26, 190], [x, 190], [x, B]], hiz(I)) : D.yuk([[x, T], [x, B]], hiz(I));
        o += `<g class="${z.d === 'n' ? '' : 'k4-sol'}">${D.direnc(x, 148, { dik: true, cls: 'k4-k' + n })}${D.yazi(x + 16, 148, say(z.R) + ' kΩ', '', 'start')}</g>`;
        if (I) o += D.ok(x, 74, 'asagi');
        o += D.yazi(x + 12, 74, `i_${n + 1} = ${g} mA`.replace('= ? mA', '= ?'), 'dv-akim', 'start');
        if (n < X.length - 1) o += D.dugum(x, T) + D.dugum(x, B);
      });
      o += D.kaynak(50, 132, 'I', 'yukari', { cls: 'dolu' });
      o += D.ok(92, T, 'sag') + D.yazi(88, 24, `i = ${say(i)} mA`, 'dv-akim');
      sol.innerHTML = D.svg(450, 236, o, `Akım bölücü: kaynak ${say(i)} mA, kol akımları ${h.I.map((x) => (x == null ? 'belirsiz' : say(x))).join(', ')} mA`);
      const ad = (n) => html('i_' + (n + 1));
      const ac_ = k.map((z, n) => n).filter((n) => k[n].d === 'n');
      let t;
      if (h.hal === 'yolYok') t = `<p class="k1-hukum pa">Böyle devre olmaz</p><p>Bütün kollar kopuk, ama akım kaynağı ${say(i)} mA akıtmak <b>zorunda</b>. Üst düğümde KCL sağlanamaz: ${say(i)} ≠ 0. En az bir kolu geri bağla.</p>`;
      else if (h.hal === 'cokKisa') t = `<p class="k1-hukum">Toplam belli, paylaşım belli değil</p><p>İki düz tel yan yana. Dirençlerden akım geçmez ve tellerin toplamı ${say(i)} mA’dir. Telin direnci tam 0 sayıldığı için aralarındaki paylaşımı bu model söyleyemez.</p>`;
      else if (h.hal === 'kisa') {
        const n = k.findIndex((z) => z.d === 'k');
        t = `<p class="k1-hukum">Akımın tamamı telden geçiyor</p><p>${n + 1}. kolun telinin direnci 0. Üst ve alt tel <b>aynı düğüm</b> oldu, aradaki gerilim 0 V. Öbür kollarda ${html('I = V')}/R = 0. ${html('R_' + (n + 1))}’in içinden de akım geçmez.</p>`;
      } else if (ac_.length === 1) t = `<p class="k1-hukum">Tek yol kaldı</p><p>Kopuk koldan akım geçmez. ${say(i)} mA’nin tamamı ${ac_[0] + 1}. koldan akıyor. V = ${say(k[ac_[0]].R)} · ${say(i)} = ${say(h.V)} V.</p>`;
      else {
        const m = ac_.reduce((a, b) => (h.I[b] > h.I[a] ? b : a));
        const esit = ac_.every((n) => k[n].R === k[ac_[0]].R);
        const [p, q] = ac_;
        t =
          (ac_.length === 2
            ? `<p class="k1-h">${ad(p)} = ${kes(say(k[q].R), `${say(k[p].R)} + ${say(k[q].R)}`)} · ${say(i)} <b>${es(h.I[p])} mA</b></p><p class="k1-h">${ad(q)} = ${kes(say(k[p].R), `${say(k[p].R)} + ${say(k[q].R)}`)} · ${say(i)} <b>${es(h.I[q])} mA</b></p><p>Kesrin üstünde <b>karşı kolun</b> direnci var. `
            : `<p>Üç kolda “karşı direnç” kuralı doğrudan yazılamaz. Payı iletkenlik verir: ${html('i_k')} = ${kes('G<sub>k</sub>', 'toplam G')} · i. `) +
          (esit ? 'Dirençler eşit, akım eşit bölünüyor.</p>' : `En çok akım en küçük dirençten geçiyor: ${ad(m)}.</p>`) +
          `<p class="k1-h">Ortak gerilim: V = ${say(k[m].R)} · ${say(h.I[m])} ${es(h.V)} V</p>`;
      }
      ac.innerHTML = t + (not ? `<p class="k1-not">${not}</p>` : '');
      tb.innerHTML =
        '<table class="k4-tb"><thead><tr><th scope="col">Kol</th><th scope="col">R</th><th scope="col">G = 1/R</th><th scope="col">Pay</th><th scope="col">Akım</th></tr></thead><tbody>' +
        k
          .map((z, n) => {
            const G = z.d === 'k' ? 'sonsuz' : z.d === 'a' ? '0' : say(1 / z.R) + ' mS';
            const I = h.I[n];
            const pay = I == null ? null : (100 * I) / i;
            return `<tr><th scope="row">${n + 1}. kol</th><td>${z.d === 'k' ? '0 (tel)' : z.d === 'a' ? 'kopuk' : say(z.R) + ' kΩ'}</td><td>${G}</td><td class="k4-pay">${pay == null ? 'belirsiz' : `<i class="k${n}" style="width:${pay.toFixed(1)}%"></i><span>%${D.say(pay, 1)}</span>`}</td><td>${I == null ? '?' : say(I) + ' mA'}</td></tr>`;
          })
          .join('') +
        '</tbody></table>';
      kol[2].kutu.hidden = !uclu;
      b3.textContent = uclu ? 'Üçüncü kolu çıkar' : 'Üçüncü kolu ekle';
      but.forEach(([a, b], n) => {
        a.classList.toggle('on', kol[n].d === 'k');
        b.classList.toggle('on', kol[n].d === 'a');
        a.setAttribute('aria-pressed', kol[n].d === 'k');
        b.setAttribute('aria-pressed', kol[n].d === 'a');
        a.textContent = kol[n].d === 'k' ? 'Teli kaldır' : 'Kısa devre et';
        b.textContent = kol[n].d === 'a' ? 'Kolu bağla' : 'Kolu kopar';
      });
    }
    ciz();
  };

  // ---------------------------------------------------------------- 4) çapraz devrede R_AB indirgeme
  // Her direncin yolu (p) iki düğümü arasındaki teldir. İki sorunun bağlantısı aynı, değerleri farklı.
  const [Xa, Xp, Xq, Xs, Yu, Yd] = [24, 130, 250, 370, 50, 210];
  const AG = {
    r1: { u: ['A', 'P'], p: [[Xa, Yu], [Xp, Yu]], x: 78, y: Yu, e: [78, 27] },
    r2: { u: ['P', 'B'], p: [[Xp, Yu], [Xp, Yd]], x: Xp, y: 130, dik: true, e: [114, 130, 'end'] },
    r3: { u: ['P', 'Q'], p: [[Xp, Yu], [Xq, Yu]], x: 190, y: Yu, e: [190, 27] },
    r4: { u: ['P', 'K'], p: [[Xp, Yu], [Xq, Yd]], x: 190, y: 130, don: 53.13, e: [186, 163, 'end'] },
    r5: { u: ['Q', 'K'], p: [[Xq, Yu], [Xq, Yd]], x: Xq, y: 116, dik: true, e: [265, 100, 'start'] },
    r6: { u: ['Q', 'S'], p: [[Xq, Yu], [Xs, Yu]], x: 310, y: Yu, e: [310, 27] },
    r7: { u: ['S', 'K'], p: [[Xs, Yu], [Xq, Yd]], x: 310, y: 130, don: 126.87, e: [322, 160, 'start'] },
    r8: { u: ['S', 'köşe'], p: [[Xs, Yu], [Xs, Yd]], x: Xs, y: 116, dik: true, e: [386, 116, 'start'] },
    r9: { u: ['köşe', 'K'], p: [[Xs, Yd], [Xq, Yd]], x: 310, y: Yd, e: [310, 235] },
    r10: { u: ['B', 'K'], p: [[Xp, Yd], [Xq, Yd]], x: 190, y: Yd, e: [190, 235] },
  };
  const dikR = (x, p, u) => ({ u, p, x, y: 130, dik: true, e: [x + 16, 130, 'start'] });
  // [çift, yeni direnç]. Türü ve değeri karar() ve hesap bulur.
  const ADIM = [
    [['r8', 'r9'], 'a1', dikR(Xs, [[Xs, Yu], [Xs, Yd], [Xq, Yd]], ['S', 'K'])],
    [['a1', 'r7'], 'a2', dikR(Xs, [[Xs, Yu], [Xs, Yd], [Xq, Yd]], ['S', 'K'])],
    [['r6', 'a2'], 'a3', dikR(Xs, [[Xq, Yu], [Xs, Yu], [Xs, Yd], [Xq, Yd]], ['Q', 'K'])],
    [['a3', 'r5'], 'a4', dikR(Xq, [[Xq, Yu], [Xq, Yd]], ['Q', 'K'])],
    [['r3', 'a4'], 'a5', dikR(Xq, [[Xp, Yu], [Xq, Yu], [Xq, Yd]], ['P', 'K'])],
    [['a5', 'r4'], 'a6', dikR(Xq, [[Xp, Yu], [Xq, Yu], [Xq, Yd]], ['P', 'K'])],
    [['a6', 'r10'], 'a7', dikR(Xq, [[Xp, Yu], [Xq, Yu], [Xq, Yd], [Xp, Yd]], ['P', 'B'])],
    [['a7', 'r2'], 'a8', dikR(Xp, [[Xp, Yu], [Xp, Yd]], ['P', 'B'])],
    [['r1', 'a8'], 'a9', dikR(Xp, [[Xa, Yu], [Xp, Yu], [Xp, Yd]], ['A', 'B'])],
  ];
  const RAB = {
    s: { ad: 'Soru 4.9', R: [2, 4, 2, 6, 6, 10, 6, 1, 2, 9] },
    i: { ad: 'İkiz 4.9', R: [4, 3, 6, 4, 12, 8, 12, 2, 4, 3] },
  };
  const DYER = { A: [8, Yu], B: [8, Yd], P: [Xp, 26], Q: [Xq, 26], S: [Xs, 26], K: [Xq, 235], köşe: [Xs, 233] };
  // k. adıma kadar indirgenmiş dirençler
  function rabDurum(q, k) {
    let l = Object.entries(AG).map(([id, g], n) => Object.assign({ id, R: q.R[n], ad: say(q.R[n]) + ' kΩ' }, g));
    const kay = [];
    for (let m = 0; m < k; m++) {
      const [c, id, g] = ADIM[m];
      const [i, j] = c.map((x) => l.findIndex((e) => e.id === x));
      const t = karar(l, ['A', 'B'], i, j).tur;
      const [x, y] = [l[i].R, l[j].R];
      const R = t === 'seri' ? x + y : par(x, y);
      kay.push({ t, x, y, R, u: g.u });
      l = l.filter((e) => !c.includes(e.id)).concat(Object.assign({ id, R, ad: say(R) + ' kΩ' }, g));
    }
    return { l, kay };
  }
  const islem = (z) => (z.t === 'seri' ? `${say(z.x)} + ${say(z.y)} = ${say(z.R)}` : `${say(z.x)} ∥ ${say(z.y)} = ${say(z.x * z.y)}/${say(z.x + z.y)} = ${say(z.R)}`);
  V.reg.rabIndirge = function (host) {
    const c = kart(host, 'Çapraz devrede eşdeğer direnci adım adım bulma', 'k4');
    let q = RAB.s;
    let k = 0;
    let sec = [];
    let mesaj = '';
    let hata = null; // yanlış seçilen çift, düğümleri boyanır
    let ipucu = false;
    let odak = null;
    const bas = () => {
      k = 0;
      sec = [];
      mesaj = '';
      hata = null;
      ipucu = false;
      odak = null;
      ciz();
    };
    secim(c, 'Devre', Object.entries(RAB).map(([a, x]) => [a, x.ad]), 's', (a) => {
      q = RAB[a];
      bas();
    });
    const [sol, ac] = iki(c);
    const r = el('div', 'viz-row k1-sat');
    const r2 = el('div', 'viz-row k1-sat');
    const tb = el('div', 'k4-kay');
    c.append(r, r2, tb);
    const bS = dugme(r, 'Seri birleştir', () => dene('seri'), 'primary');
    const bP = dugme(r, 'Paralel birleştir', () => dene('paralel'), 'primary');
    const bI = dugme(r2, 'İpucu', () => {
      ipucu = true;
      hata = null;
      sec = [];
      const [i, j] = cift();
      const l = rabDurum(q, k).l;
      const t = karar(l, ['A', 'B'], i, j);
      mesaj = `<p class="k1-not"><b>İpucu:</b> ${t.tur === 'seri' ? `${t.ortak[0]} düğümüne kaç direnç bağlı, say.` : `${t.ortak.join(' ile ')} arasında doğrudan kaç direnç var, say.`} Uçlardan en uzak yere bak.</p>`;
      ciz();
    });
    const bG = dugme(r2, 'Bu adımı göster', () => {
      sec = cift().map((n) => rabDurum(q, k).l[n].id);
      const l = rabDurum(q, k).l;
      dene(karar(l, ['A', 'B'], ...cift()).tur);
    });
    const bU = dugme(r2, 'Geri al', () => {
      k--;
      sec = [];
      hata = null;
      mesaj = '<p>Son birleştirme geri alındı.</p>';
      ciz();
    });
    dugme(r2, 'Baştan', bas);
    const cift = () => ADIM[k][0].map((x) => rabDurum(q, k).l.findIndex((e) => e.id === x));
    function tut(id) {
      if (k >= ADIM.length) return;
      if (sec.includes(id)) sec = sec.filter((x) => x !== id);
      else sec = [...sec, id].slice(-2);
      hata = null;
      mesaj = '';
      ipucu = false;
      odak = id;
      ciz();
    }
    function dene(t) {
      const l = rabDurum(q, k).l;
      const [i, j] = sec.map((x) => l.findIndex((e) => e.id === x));
      const d = karar(l, ['A', 'B'], i, j);
      ipucu = false;
      if (d.tur !== t) {
        hata = [i, j];
        mesaj = `<p class="k1-hukum pa">${t === 'seri' ? 'Seri' : 'Paralel'} değil${d.tur === 'yok' ? '' : ', ' + d.tur}</p><p>${neden(l, ['A', 'B'], i, j)}</p>${d.tur === 'yok' ? '<p>Bu çift şimdi birleşmez. Başka bir çift birleşince durum değişebilir.</p>' : ''}`;
        return ciz();
      }
      const once = neden(l, ['A', 'B'], i, j);
      k++;
      sec = [];
      hata = null;
      const z = rabDurum(q, k).kay[k - 1];
      odak = ADIM[k - 1][1];
      mesaj = `<p class="k1-hukum ak">${z.t === 'seri' ? 'Seri' : 'Paralel'}: ${islem(z)} kΩ</p><p>${once}</p><p>Yeni direnç <b>${z.u.join(' ile ')}</b> arasında.</p>`;
      ciz();
    }
    function ciz() {
      const { l, kay } = rabDurum(q, k);
      const bitti = k >= ADIM.length;
      let o = D.tel([[Xa, Yd], [Xp, Yd]]);
      if (hata) {
        const d = [...new Set(hata.flatMap((n) => l[n].u))];
        d.forEach((x, m) => {
          const [X, Y] = { A: [Xa, Yu], B: [Xp, Yd], P: [Xp, Yu], Q: [Xq, Yu], S: [Xs, Yu], K: [Xq, Yd], köşe: [Xs, Yd] }[x];
          o += `<circle class="k4-hal d${m}" cx="${X}" cy="${Y}" r="15"/>`;
        });
      }
      l.forEach((e) => (o += D.tel(e.p)));
      const say_ = {};
      l.forEach((e) => e.u.forEach((x) => (say_[x] = (say_[x] || 0) + 1)));
      [['P', Xp, Yu], ['Q', Xq, Yu], ['S', Xs, Yu], ['K', Xq, Yd], ['köşe', Xs, Yd]].forEach(([n, x, y]) => (say_[n] ? (o += (n === 'köşe' ? '' : D.dugum(x, y)) + D.yazi(...DYER[n], n, n === 'köşe' ? 'dv-k' : 'k4-ad')) : 0));
      if (say_.B > 1 || (say_.B && k < 8)) o += D.dugum(Xp, Yd);
      o += uc(Xa, Yu) + uc(Xa, Yd) + D.yazi(...DYER.A, 'A', 'k4-ad') + D.yazi(...DYER.B, 'B', 'k4-ad');
      const ip = ipucu ? karar(l, ['A', 'B'], ...cift()).ortak : [];
      ip.forEach((n) => {
        const [X, Y] = { P: [Xp, Yu], Q: [Xq, Yu], S: [Xs, Yu], K: [Xq, Yd], köşe: [Xs, Yd], B: [Xp, Yd] }[n];
        o += `<circle class="k4-ipu" cx="${X}" cy="${Y}" r="14"/>`;
      });
      l.forEach((e) => {
        const s = sec.includes(e.id);
        const y = k && e.id === ADIM[k - 1][1];
        o += `<g class="k4-dok ${s ? 'sec' : ''} ${y ? 'yeni' : ''}" data-id="${e.id}" ${bitti ? '' : 'tabindex="0" role="button"'} aria-pressed="${s}" aria-label="${e.ad.replace('kΩ', 'kiloohm')}, ${e.u.join(' ile ')} arasında"><circle class="k4-tut" cx="${e.x}" cy="${e.y}" r="27"/>${dir(e, '')}${D.yazi(e.e[0], e.e[1], e.ad, '', e.e[2])}</g>`;
      });
      sol.innerHTML = D.svg(430, 252, o, `${q.ad}: ${l.length} direnç kaldı: ${l.map((e) => e.ad + ' ' + e.u.join('–')).join(', ')}`).replace('role="img"', 'role="group"');
      if (!bitti)
        sol.querySelectorAll('.k4-dok').forEach((g) => {
          g.onclick = () => tut(g.dataset.id);
          g.onkeydown = (e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            tut(g.dataset.id);
            const y = sol.querySelector(`[data-id="${odak}"]`);
            if (y) y.focus({ preventScroll: true });
          };
        });
      bS.disabled = bP.disabled = sec.length !== 2 || bitti;
      bI.disabled = bG.disabled = bitti;
      bU.disabled = !k;
      ac.innerHTML =
        (mesaj || (sec.length ? '' : `<p>${k ? '' : 'Devrede on direnç var. '}Birleşebilecek <b>iki dirence</b> dokun, sonra “Seri” ya da “Paralel”i seç. Yanlış seçersen neden olmadığını yazar.</p><p class="k1-kck">Klavyede: Tab ile gez, Enter ile seç.</p>`)) +
        (sec.length && !hata ? `<p>Seçtiğin: <b>${sec.map((x) => l.find((e) => e.id === x).ad).join('</b> ve <b>')}</b>. ${sec.length === 1 ? 'Bir direnç daha seç.' : 'Seri mi, paralel mi?'}</p>` : '') +
        (bitti ? `<p class="k1-not"><b>${html('R_AB')} = ${l[0].ad}.</b> Dokuz adımın hepsi sağdan sola gitti: seri, paralel, seri, paralel…</p>` : '');
      tb.innerHTML = k
        ? `<table class="k4-tb"><thead><tr><th scope="col">Adım</th><th scope="col">Bağlantı</th><th scope="col">İşlem (kΩ)</th><th scope="col">Nerede?</th></tr></thead><tbody>${kay.map((z, n) => `<tr><th scope="row">${n + 1}</th><td>${z.t}</td><td>${islem(z)}</td><td>${z.u.join('–')}</td></tr>`).join('')}</tbody></table>`
        : '';
    }
    ciz();
  };

  // ---------------------------------------------------------------- 5) geriye doğru çözüm
  const GER = {
    s: { ad: 'Soru 4.10', Ru: 6, R2: 2, R3: 3, R4: 6, Ra: 3, Rb: 1, Rd: 4, I4: 0.5 },
    i: { ad: 'İkiz 4.10', Ru: 5, R2: 2, R3: 6, R4: 12, Ra: 2, Rb: 1, Rd: 3, I4: 0.5 },
  };
  function gerHesap(q) {
    const Vb = q.R4 * q.I4;
    const I3 = Vb / q.R3;
    const I2 = I3 + q.I4;
    const Va = q.R2 * I2 + Vb;
    const I5 = Va / (q.Ra + q.Rb);
    const I1 = I2 + I5;
    return { Vb, I3, I2, Va, I5, I1, Vo: q.Ru * I1 + Va + q.Rd * I1 };
  }
  // Her büyüklük için bir soru karesi, bir cevap karesi
  function gerKare(q) {
    const h = gerHesap(q);
    const s = say;
    const H = html;
    const A = [
      ['Vb', 'b4', `<b>1. Ohm.</b> ${s(q.R4)} kΩ’dan ${s(q.I4)} mA geçiyor. b ile alt tel arasındaki ${H('V_b')} gerilimi kaç?`, `${H('V_b')} = ${s(q.R4)} · ${s(q.I4)} = <b>${s(h.Vb)} V</b>. Akımı bilinen dirençte gerilim hemen çıkar.`],
      ['I3', 'b3', `<b>2. Paralel kol.</b> ${s(q.R3)} kΩ de b ile alt tel arasında. ${H('I_3')} kaç?`, `Gerilimi aynı: ${s(h.Vb)} V. ${H('I_3')} = ${s(h.Vb)}/${s(q.R3)} = <b>${s(h.I3)} mA</b>.`],
      ['I2', 'b2', `<b>3. KCL, b düğümü.</b> b’den iki akım çıkıyor. b’ye gelen ${H('I_2')} kaç?`, `${H('I_2')} = ${H('I_3')} + ${H('I_4')} = ${s(h.I3)} + ${s(q.I4)} = <b>${s(h.I2)} mA</b>.`],
      ['Va', 'b2', `<b>4. a düğümünün gerilimi.</b> ${s(q.R2)} kΩ’dan ${s(h.I2)} mA geçiyor, altında ${s(h.Vb)} V var. ${H('V_a')} kaç?`, `${H('V_a')} = ${s(q.R2)} · ${s(h.I2)} + ${s(h.Vb)} = <b>${s(h.Va)} V</b>. Üst üste duran iki gerilim toplandı.`],
      ['I5', 'b5', `<b>5. Sağ kol.</b> ${s(q.Ra)} ve ${s(q.Rb)} kΩ seri, ikisi birlikte a ile alt tel arasında. ${H('I_5')} kaç?`, `${H('I_5')} = ${s(h.Va)}/(${s(q.Ra)} + ${s(q.Rb)}) = <b>${s(h.I5)} mA</b>.`],
      ['I1', 'b1', `<b>6. KCL, a düğümü.</b> a’dan ${H('I_2')} ve ${H('I_5')} çıkıyor. Kaynaktan gelen ${H('I_1')} kaç?`, `${H('I_1')} = ${s(h.I2)} + ${s(h.I5)} = <b>${s(h.I1)} mA</b>.`],
      ['Vo', 'b0', `<b>7. KVL, dış halka.</b> ${H('I_1')} hangi iki dirençten geçiyor? ${H('V_o')} kaç?`, `Üstteki ${s(q.Ru)} kΩ ve <b>dönüşteki ${s(q.Rd)} kΩ</b>. ${H('V_o')} = ${s(q.Ru)} · ${s(h.I1)} + ${s(h.Va)} + ${s(q.Rd)} · ${s(h.I1)} = <b>${s(h.Vo)} V</b>.`],
    ];
    const f = [{ bil: [], yer: 'b4', msg: `Bilinen tek akım ${H('I_4')} = ${s(q.I4)} mA. Oradan başlayıp kaynağa doğru yürüyeceğiz. Her adımda önce soru gelir. Cevabı kendin bul, sonra › tuşuna bas.` }];
    A.forEach(([k, yer, so, ce], n) => {
      const bil = A.slice(0, n).map((x) => x[0]);
      f.push({ bil, yer, soru: k, msg: so });
      f.push({ bil: [...bil, k], yer, yeni: k, msg: ce });
    });
    const P = [q.Ru, q.Rd].map((R) => R * h.I1 ** 2).concat([q.R2 * h.I2 ** 2, q.R3 * h.I3 ** 2, q.R4 * q.I4 ** 2, (q.Ra + q.Rb) * h.I5 ** 2]);
    const top = P.reduce((a, b) => a + b, 0);
    f.push({ bil: A.map((x) => x[0]), P: top, msg: `<b>Güçle sağla.</b> Kaynak ${s(h.Vo)} · ${s(h.I1)} = ${s(h.Vo * h.I1)} mW verir. Dirençler ${P.map(s).join(' + ')} = <b>${s(top)} mW</b> çeker. Tuttu.` });
    return f;
  }
  V.reg.geriyeCoz = function (host) {
    const BIR = { Vb: 'V', Va: 'V', Vo: 'V', I1: 'mA', I2: 'mA', I3: 'mA', I5: 'mA' };
    const SIM = { Vb: 'V_b', Va: 'V_a', Vo: 'V_o', I1: 'I_1', I2: 'I_2', I3: 'I_3', I5: 'I_5' };
    const P = new V.Player(host, {
      views: Object.entries(GER).map(([k, q]) => [k, q.ad]),
      stageClass: 'k1-sahne',
      legend: [['cmp', 'şu an bakılan yer'], ['done', 'bulundu']],
      render(f, sure, P) {
        const q = GER[P.view];
        const h = gerHesap(q);
        const v = (k) => f.bil.includes(k);
        const [T, O, B] = [45, 142, 250];
        const yer = (k) => (f.yer === k ? 'k4-parla' : '');
        let o = D.tel([[70, T], [390, T], [390, B], [70, B], [70, T]]) + D.tel([[200, T], [200, O]]) + D.tel([[150, B], [150, O], [250, O], [250, B]]);
        const y = (p, I) => (o += D.yuk(p, hiz(I * 5)));
        y([[200, O], [250, O], [250, B]], q.I4);
        if (v('I3')) y([[200, O], [150, O], [150, B]], h.I3);
        if (v('I2')) y([[200, T], [200, O]], h.I2);
        if (v('I5')) y([[200, T], [390, T], [390, B], [250, B]], h.I5);
        if (v('I1')) y([[150, B], [70, B], [70, T], [200, T]], h.I1);
        const R = (x, yy, dik, r, k, e) => (o += D.direnc(x, yy, { dik, cls: yer(k) }) + D.yazi(e[0], e[1], say(r) + ' kΩ', '', e[2]));
        // I1'in geçtiği iki direnç KVL adımında birlikte parlar
        R(137, T, false, q.Ru, 'b0', [137, 21]);
        R(105, B, false, q.Rd, 'b0', [105, 274]);
        R(200, 99, true, q.R2, 'b2', [216, 101, 'start']);
        R(150, 200, true, q.R3, 'b3', [134, 200, 'end']);
        R(250, 200, true, q.R4, 'b4', [266, 200, 'start']);
        R(315, T, false, q.Ra, 'b5', [315, 21]);
        R(390, 150, true, q.Rb, 'b5', [406, 150, 'start']);
        o += D.kaynak(70, 150, 'V', 'yukari', { cls: 'dolu ' + (f.yer === 'b0' ? 'simdi' : v('Vo') ? 'ak' : '') });
        o += D.yazi(44, 150, v('Vo') ? say(h.Vo) + ' V' : 'V_o', v('Vo') ? 'k4-bul' : '', 'end');
        [[200, T], [200, O], [150, B], [250, B]].forEach((p) => (o += D.dugum(...p)));
        const ak = (k, x, yy, yon, tx, ty, hz) => {
          const b = k === 'I4' || v(k);
          const I = k === 'I4' ? q.I4 : h[k];
          const sim = k === 'I4' ? 'I_4' : SIM[k];
          o += D.ok(x, yy, yon, b ? '' : 'soluk') + D.yazi(tx, ty, b ? `${sim} = ${say(I)}` : f.soru === k ? sim + ' = ?' : sim, (b ? 'dv-akim' : 'dv-k') + (f.yeni === k ? ' k4-yanip' : ''), hz);
        };
        ak('I1', 94, T, 'sag', 80, 21);
        ak('I5', 244, T, 'sag', 246, 68);
        ak('I2', 200, 62, 'asagi', 188, 68, 'end');
        ak('I3', 150, 162, 'asagi', 138, 160, 'end');
        ak('I4', 250, 162, 'asagi', 262, 160, 'start');
        if (f.yer === 'b1') o += `<circle class="k4-ipu" cx="200" cy="${T}" r="14"/>`;
        const g = (k, x, yy, ad) => (o += D.yazi(x, yy, v(k) ? `${SIM[k]} = ${say(h[k])} V` : f.soru === k ? SIM[k] + ' = ?' : ad, v(k) ? 'k4-bul' + (f.yeni === k ? ' k4-yanip' : '') : 'k4-ad'));
        g('Va', 205, 21, 'a');
        g('Vb', 200, v('Vb') || f.soru === 'Vb' ? 226 : 160, 'b');
        P.stage.innerHTML =
          D.svg(450, 290, o, `${q.ad} devresi. Bulunanlar: ${f.bil.map((k) => `${SIM[k].replace('_', '')} = ${say(h[k])} ${BIR[k]}`).join(', ') || 'yalnız I4 = ' + say(q.I4) + ' mA'}`) +
          `<div class="k4-bil"><span class="ver">${html('I_4')} = ${say(q.I4)} mA</span>${['Vb', 'I3', 'I2', 'Va', 'I5', 'I1', 'Vo'].map((k) => `<span class="${v(k) ? 'var' : f.soru === k ? 'sor' : ''}">${html(SIM[k])}${v(k) ? ` = ${say(h[k])} ${BIR[k]}` : f.soru === k ? ' = ?' : ''}</span>`).join('')}</div>`;
      },
    });
    P.card.classList.add('k1', 'k4');
    P.msg.setAttribute('aria-live', 'polite');
    P.delay = function () {
      return 5500 / [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5, 8][this.speed];
    };
    const eski = P.setView;
    P.setView = (k) => {
      eski(k);
      P.load(gerKare(GER[k]));
    };
    P.load(gerKare(GER.s));
  };

  V.k4 = { karar, DEV, SPS, gerBol, HAZIR, akimBol, AG, ADIM, RAB, rabDurum, GER, gerHesap, gerKare }; // tex/dogrula/konu04.py bunları okur
})();

/* Konu 5 arayüzleri: kopruTani, ucgenYildiz, donusumAntrenman, kopruDonusum, dengeliKopru
   Gösterim: R1 = a–c, R2 = a–b, R3 = b–c (köprü), R4 = c–d, R5 = b–d. Ra, Rb, Rc kendi ucunda, ortak nokta n. */
(function () {
  'use strict';
  const V = window.BZV;
  const D = V.D;
  const el = V.el;
  // Tam çıkan sayı en çok üç, çıkmayan iki basamakla yazılır
  const tam = (x) => Math.abs(x * 1000 - Math.round(x * 1000)) < 1e-6;
  const say = (x) => D.say(x, tam(x) ? 3 : 2);
  const es = (x) => (tam(x) ? '= ' : '≈ ') + say(x);
  // Yuvarlanmış girdiyle yazılan sonuç: girdilerden biri tam değilse ≈
  const esY = (x, ...g) => (g.every(tam) ? es(x) : '≈ ' + say(x));
  // Metin → HTML: R_a alt simge, **kalın**
  const H = (s) => D.html(s).replace(/<sub>e<\/sub>ş/g, '<sub>eş</sub>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  const p = (s, cls) => `<p${cls ? ` class="${cls}"` : ''}>${H(s)}</p>`;
  const rnd = (a) => a[Math.floor(Math.random() * a.length)];
  const kar = (a) => a.map((x) => [Math.random(), x]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
  const par = (x, y) => (x === Infinity ? y : y === Infinity ? x : (x * y) / (x + y));
  const EKI = { 1: 'i', 2: 'yi', 3: 'ü', 4: 'ü', 5: 'i', a: 'yı', b: 'yi', c: 'yi' }; // R_1'i, R_a'yı …

  // ---------------------------------------------------------------- hesap
  // Üçgen [R1, R2, R3] → yıldız [Ra, Rb, Rc] ve tersi
  const yildizYap = ([r1, r2, r3]) => {
    const s = r1 + r2 + r3;
    return [(r1 * r2) / s, (r2 * r3) / s, (r1 * r3) / s];
  };
  const carpTop = ([a, b, c]) => a * b + b * c + a * c;
  const ucgenYap = (y) => {
    const P = carpTop(y);
    return [P / y[1], P / y[2], P / y[0]];
  };
  // Köprüyü düğüm denklemleriyle çözer (dönüşüm kullanmaz). R3 = 0 tel, Infinity sökük. rd: d ile kaynağın − ucu arası.
  function kopruCoz(U, R, rd) {
    const [g1, g2, g3, g4, g5] = R.map((r) => 1 / r);
    let c;
    let b;
    if (R[2] === 0) c = b = (g1 + g2) / (g1 + g2 + g4 + g5);
    else {
      const m = g1 + g3 + g4;
      const n = g2 + g3 + g5;
      const det = m * n - g3 * g3;
      c = (g1 * n + g3 * g2) / det;
      b = (g2 * m + g3 * g1) / det;
    }
    const Rad = 1 / (g1 * (1 - c) + g2 * (1 - b));
    const I = U / (Rad + (rd || 0));
    const Vd = I * (rd || 0);
    const u = I * Rad;
    const i = [g1 * (1 - c) * u, g2 * (1 - b) * u, 0, g4 * c * u, g5 * b * u];
    i[2] = i[0] - i[3]; // + ise c'den b'ye
    if (Math.abs(i[2]) < 1e-12) i[2] = 0;
    return { Rad, I, Va: Vd + u, Vb: Vd + b * u, Vc: Vd + c * u, Vd, i };
  }
  // Köprü sorusunu metindeki iki yoldan yürütür
  function soruCoz(q) {
    const [r1, r2, r3, r4, r5] = q.R;
    const S = r1 + r2 + r3;
    const [Ra, Rb, Rc] = yildizYap([r1, r2, r3]);
    const sol = Rc + r4;
    const sag = Rb + r5;
    const pr = par(sol, sag);
    const Res = Ra + pr + q.rd;
    const I1 = q.V / Res;
    const Io = (I1 * sag) / (sol + sag);
    const Ib = I1 - Io;
    const Vd = q.rd * I1;
    // Öbür yol: c merkezli yıldız (kolları a: R1, b: R3, d: R4)
    const P = r1 * r3 + r3 * r4 + r1 * r4;
    const Rab = P / r4;
    const Rbd = P / r1;
    const Rad = P / r3;
    const ab = par(Rab, r2);
    const bd = par(Rbd, r5);
    const Uad = q.V - Vd;
    const Isag = Uad / (ab + bd);
    return { S, Ra, Rb, Rc, sol, sag, pr, Res, I1, Io, Ib, Va: q.V, Vd, Vc: Vd + r4 * Io, Vb: Vd + r5 * Ib, P, Rab, Rbd, Rad, ab, bd, seri: ab + bd, ad: par(ab + bd, Rad), Uad, Isag, iad: Uad / Rad, ibd: (Isag * bd) / Rbd };
  }
  V.k5 = { yildizYap, ucgenYap, kopruCoz, soruCoz };

  // ---------------------------------------------------------------- çizim
  const ZIK = '-23,0 -17,0 -14,-8 -8,8 -2,-8 4,8 10,-8 15,0 23,0';
  const satirlar = (x, y, ls, hiza) =>
    ls.map((l, k) => (Array.isArray(l) ? D.yazi(x, y + k * 17, l[0], l[1], hiza) : D.yazi(x, y + k * 17, l, '', hiza))).join('');
  // İki nokta arasında eğik de olabilen direnç. o: cls, ad (satırlar), yer [x, y, hiza], hiz (+ ise p → q), ek (style)
  function dir(a, b, o) {
    const mx = (a[0] + b[0]) / 2;
    const my = (a[1] + b[1]) / 2;
    const aci = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
    const h = o.hiz || 0;
    return (
      `<g class="k5-d ${o.cls || ''}"${o.ek || ''}>` + D.tel([a, b]) + D.yuk(h >= 0 ? [a, b] : [b, a], Math.abs(h)) +
      `<g class="dv-dir" transform="translate(${mx},${my}) rotate(${aci})"><rect x="-23" y="-12" width="46" height="24" rx="4"/><polyline points="${ZIK}"/></g>` +
      (o.ad ? satirlar(o.yer[0], o.yer[1], [].concat(o.ad), o.yer[2]) : '') + '</g>'
    );
  }
  const telAk = (nok, hiz) => D.tel(nok) + D.yuk(nok, hiz || 0);
  const okBuyuk = (x, y, sag, k) => `<path class="dv-ok" d="M-7,-5.5 L7,0 L-7,5.5 Z" transform="translate(${x},${y}) scale(${sag ? k : -k},${k})"/>`;

  // Köprü: a üstte, c solda, b sağda, d altta; kaynak solda, + ucu yukarıda
  const A = [230, 40];
  const B = [330, 150];
  const C = [130, 150];
  const E = [230, 260];
  const N = [230, 113];
  const KOL = { 1: [A, C], 2: [A, B], 3: [C, B], 4: [C, E], 5: [B, E] };
  const YER = { 1: [152, 80, 'end'], 2: [308, 80, 'start'], 3: [230, 128, 'middle'], 4: [152, 207, 'end'], 5: [308, 207, 'start'] };
  const kolu = (k, o) => dir(KOL[k][0], KOL[k][1], Object.assign({ yer: YER[k] }, o));
  // Kaynak kolu. o: V etiketi, rd etiketi, hiz, I etiketi
  function cevre(o) {
    let s = telAk([E, [230, 300], [28, 300], [28, 40], A], o.hiz);
    s += D.kaynak(28, 170, 'V', 'yukari') + D.yazi(53, 170, o.V, '', 'start');
    if (o.rd) s += D.direnc(130, 300) + D.yazi(130, 324, o.rd);
    if (o.I) s += D.ok(75, 40, 'sag') + D.yazi(75, 19, o.I, 'dv-akim');
    return s;
  }
  const HARF = { a: [230, 17], b: [353, 150], c: [107, 150], d: [250, 270] };
  const NOK = { a: A, b: B, c: C, d: E };
  const nokta = (l) => D.dugum(...NOK[l]) + D.yazi(...HARF[l], l, 'dv-vur');
  const KW = 400;

  // Üçgen ve yıldız kutuları. h = [üst, sol, sağ] köşe harfleri; kenarlar sol (üst–sol), sag (üst–sağ), alt (sol–sağ)
  const U = [150, 36];
  const L = [50, 196];
  const G = [250, 196];
  const M = [150, 143];
  const uclar = (h, isaret) =>
    [[U, [150, 14]], [L, [30, 200]], [G, [270, 200]]]
      .map(([n, y], k) => (isaret && isaret.includes(h[k]) ? `<circle class="k5-uc" cx="${n[0]}" cy="${n[1]}" r="9"/>` : '') + D.dugum(...n) + D.yazi(...y, h[k], 'dv-vur'))
      .join('');
  // e = {sol, sag, alt}: dir seçenekleri
  function ucgenCiz(h, e, isaret, ad, ek) {
    return D.svg(300, 240,
      dir(U, L, Object.assign({ yer: [74, 106, 'end'] }, e.sol)) + dir(U, G, Object.assign({ yer: [226, 106, 'start'] }, e.sag)) +
      dir(L, G, Object.assign({ yer: [150, 224, 'middle'] }, e.alt)) + uclar(h, isaret) + (ek || ''), ad);
  }
  function yildizCiz(h, e, isaret, ad, ek) {
    return D.svg(300, 240,
      dir(U, M, Object.assign({ yer: [172, 80, 'start'] }, e.ust)) + dir(M, L, Object.assign({ yer: [96, 128, 'end'] }, e.sol)) +
      dir(M, G, Object.assign({ yer: [204, 128, 'start'] }, e.sag)) + uclar(h, isaret) +
      `<circle class="k5-n" cx="150" cy="143" r="4.2"/>` + D.yazi(150, 163, 'n', 'k5-ny') + (ek || ''), ad);
  }
  const hedef = (a, b, r) => `<path class="k5-hdf" data-r="${r}" d="M${a} L${b}"/>`;
  const cipler = (r, liste, fn) =>
    liste.map(([k, t, uzun]) => {
      const b = D.dugme(r, t, () => fn(k));
      b.innerHTML = H(t);
      if (uzun) b.setAttribute('aria-label', uzun);
      b.dataset.v = k;
      return b;
    });

  // ---------------------------------------------------------------- 1) köprüyü tanı
  const UCLARI = { 1: 'ac', 2: 'ab', 3: 'bc', 4: 'cd', 5: 'bd' };
  const GRUP = {
    ust: { ad: 'Üst üçgen', r: [1, 2, 3], u: 'abc', tip: 'ucgen' },
    alt: { ad: 'Alt üçgen', r: [3, 4, 5], u: 'bcd', tip: 'ucgen' },
    yc: { ad: 'Merkezi c', r: [1, 3, 4], u: 'abd', tip: 'yildiz', m: 'c' },
    yb: { ad: 'Merkezi b', r: [2, 3, 5], u: 'acd', tip: 'yildiz', m: 'b' },
    ya: { ad: 'Merkezi a olur mu?', r: [1, 2], tip: 'degil', m: 'a' },
    yd: { ad: 'Merkezi d olur mu?', r: [4, 5], tip: 'degil', m: 'd' },
  };
  V.reg.kopruTani = function (host) {
    const c = D.kart(host, 'Köprüde seri, paralel, üçgen ve yıldız arama', 'k5 k5-tani k5-buyuk');
    let kip = 'cift';
    let sec = [1, 4];
    let g = { ucgen: 'ust', yildiz: 'yc' };
    let sokuk = false;
    let den = {};
    D.secim(c, 'Ne arıyorsun?', [['cift', 'Çift sor'], ['ucgen', 'Üçgenler'], ['yildiz', 'Yıldızlar']], 'cift', (k) => {
      kip = k;
      kur();
    });
    const iki = el('div', 'k1-iki');
    const sol = el('div', 'viz-stage k1-sahne');
    const sag = D.canli();
    iki.append(sol, sag);
    const r = el('div', 'viz-row k1-sat');
    const r2 = el('div', 'viz-row k1-sat');
    c.append(iki, r, r2);
    const bS = D.dugme(r2, '', () => {
      sokuk = !sokuk;
      den = {};
      sec = [1, 4];
      kur();
    });
    const ip = el('span', 'viz-hint', 'Dirençlere şekil üzerinde de dokunabilirsin.');
    r2.append(ip);
    let bt = [];
    function dokun(k) {
      k = +k;
      if (kip !== 'cift' || (sokuk && k === 3)) return;
      if (sec.includes(k)) sec = sec.filter((x) => x !== k);
      else sec = sec.length > 1 ? [sec[1], k] : [...sec, k];
      ciz();
    }
    sol.addEventListener('click', (e) => {
      const t = e.target.closest('[data-r]');
      if (t) dokun(t.dataset.r);
    });
    function kur() {
      r.innerHTML = '';
      ip.hidden = kip !== 'cift';
      if (kip === 'cift') {
        r.append(el('span', 'viz-lbl', 'İki direnç seç'));
        bt = cipler(r, [1, 2, 3, 4, 5].map((k) => [k, 'R_' + k]), dokun);
      } else
        bt = cipler(r, Object.keys(GRUP).filter((k) => (kip === 'ucgen' ? GRUP[k].tip === 'ucgen' : GRUP[k].tip !== 'ucgen')).map((k) => [k, GRUP[k].ad]), (k) => {
          g[kip] = k;
          ciz();
        });
      bS.innerHTML = H(sokuk ? 'R_3\'ü geri tak' : 'R_3\'ü sök');
      ciz();
    }
    // Çiftin durumu
    function cift(x, y) {
      const ort = [...UCLARI[x]].filter((h) => UCLARI[y].includes(h))[0];
      if (!ort) return { hal: 'yok' };
      const ucu = [1, 2, 3, 4, 5].filter((k) => k !== x && k !== y && UCLARI[k].includes(ort) && !(sokuk && k === 3)).map((k) => 'R_' + k);
      if (ort === 'a' || ort === 'd') ucu.push('kaynak V_1');
      const dis = [x, y].map((k) => UCLARI[k].replace(ort, ''));
      return { hal: ucu.length ? 'degil' : 'seri', ort, ucu: ucu.join(' ve '), dis };
    }
    function ciz() {
      const grp = kip === 'cift' || sokuk ? null : GRUP[g[kip]];
      const s = kip === 'cift' && sec.length === 2 ? cift(...sec) : null;
      let o = '';
      if (grp && grp.tip === 'ucgen') o += `<polygon class="k5-alan" points="${[...grp.u].map((h) => NOK[h].join(',')).join(' ')}"/>`;
      if (grp && grp.tip === 'yildiz') o += `<circle class="k5-alan yes" cx="${NOK[grp.m][0]}" cy="${NOK[grp.m][1]}" r="42"/>`;
      o += cevre({ V: 'V_1' });
      for (let k = 1; k <= 5; k++) {
        if (k === 3 && sokuk) continue;
        let cls = '';
        if (kip === 'cift') {
          if (sec.includes(k)) cls = 'par';
          else if (s && s.ucu && s.ucu.includes('R_' + k)) cls = 'kir';
        } else if (grp) cls = !grp.r.includes(k) ? 'sol2' : { ucgen: 'kir', yildiz: 'yes', degil: 'par' }[grp.tip];
        const seriHiz = s && s.hal === 'seri' && sec.includes(k) ? 34 : 0;
        o += kolu(k, { cls, ad: 'R_' + k, hiz: seriHiz });
      }
      o += [...'abcd'].map(nokta).join('');
      const isr = s && s.ort ? [s.ort] : grp ? (grp.u ? [...grp.u] : [grp.m]) : [];
      o += isr.map((h) => `<circle class="k5-uc" cx="${NOK[h][0]}" cy="${NOK[h][1]}" r="10"/>`).join('');
      if (kip === 'cift') for (let k = 1; k <= 5; k++) if (!(k === 3 && sokuk)) o += hedef(KOL[k][0], KOL[k][1], k);
      sol.innerHTML = D.svg(KW, 316, o, 'Köprü devresi: a üstte, c solda, b sağda, d altta' + (sokuk ? ', köprü direnci sökük' : ''));
      bt.forEach((b) => {
        b.setAttribute('aria-pressed', kip === 'cift' ? sec.includes(+b.dataset.v) : b.dataset.v === g[kip]);
        if (kip === 'cift') b.disabled = sokuk && b.dataset.v === '3';
      });
      sag.innerHTML = kip === 'cift' ? ciftYaz(s) : grupYaz(grp);
    }
    function ciftYaz(s) {
      let t;
      if (!s) t = p('İki direnç seç.', 'k1-hukum') + p('Seri için ortak düğümde **başka eleman olmamalı**. Paralel için **iki uç da** aynı iki düğümde olmalı.');
      else {
        const [x, y] = [...sec].sort();
        const cf = `R_${x} ile R_${y}`;
        den[`${x}${y}`] = s.hal;
        if (s.hal === 'seri')
          t = p(`${cf}: SERİ`, 'k1-hukum ak') + p(`Ortak düğüm **${s.ort}**. R_3 sökülünce orada başka eleman kalmadı. Birinden geçen akımın tamamı öbüründen de geçer.`) +
            p('Köprüyü zorlaştıran tek şey ortadaki dirençti.', 'k1-not');
        else if (s.hal === 'degil') {
          t = p(`${cf}: ne seri ne paralel`, 'k1-hukum pa') + p(`Ortak düğüm **${s.ort}**. Orada üçüncü eleman **${s.ucu}** de var, akım ona sapabilir: **seri değil**.`) +
            p(`Öbür uçları farklı (${s.dis[0]} ve ${s.dis[1]}): **paralel değil**.`);
          if (x === 1 && y === 4 && !sokuk) t += p('En sık yanılgı bu çift. Alt alta çizilmeleri onları seri yapmaz. R_3\'ü sök ve yeniden bak.', 'k1-not');
        } else
          t = p(`${cf}: ne seri ne paralel`, 'k1-hukum pa') + p(`R_${x} ${[...UCLARI[x]].join('–')} arasında, R_${y} ${[...UCLARI[y]].join('–')} arasında. **Ortak düğümleri bile yok**.`) +
            p('Bunlar karşılıklı kollar. Çarpımları dengeli köprüde işine yarayacak.', 'k1-kck');
      }
      const hep = [];
      for (let x = 1; x <= 5; x++) for (let y = x + 1; y <= 5; y++) if (!(sokuk && (x === 3 || y === 3))) hep.push(`${x}${y}`);
      const n = hep.filter((k) => den[k]).length;
      const seri = hep.filter((k) => den[k] === 'seri').length;
      t += p(`Denediğin çift: **${n} / ${hep.length}**. Seri: **${seri}**, paralel: **0**.`, 'k1-kck') +
        `<div class="k5-cip">${hep.map((k) => `<span class="${den[k] ? (den[k] === 'seri' ? 'seri' : 'var') : ''}">${H(`R_${k[0]}–R_${k[1]}`)}</span>`).join('')}</div>`;
      if (n === hep.length)
        t += p(sokuk ? 'Hepsini denedin. İki seri çift çıktı, devre artık seri–paralel yolla çözülür.' : 'On çiftin hiçbiri olmadı. Seri–paralel kuralı burada başlayamaz; **üç direnci birlikte** değiştirmek gerekir.', 'k1-not');
      return t;
    }
    function grupYaz(x) {
      if (sokuk) return p('R_3 yokken üçgen de yıldız da kalmaz', 'k1-hukum') + p('İki üçgenin ortak kenarı R_3\'tü. c\'de ve b\'de de artık ikişer direnç var. Dönüşüme gerek yok: R_1–R_4 ve R_2–R_5 seri.');
      const rs = x.r.map((k) => 'R_' + k);
      const dis = [1, 2, 3, 4, 5].filter((k) => !x.r.includes(k)).map((k) => 'R_' + k).join(' ve ');
      if (x.tip === 'degil')
        return p(`${x.m} yıldız noktası değil`, 'k1-hukum pa') + p(`${x.m} noktasına ${rs.join(', ')} ve **kaynak kolu** bağlı. Üçüncü eleman direnç değil.`) + p('Yıldız noktasına **yalnız üç direnç** bağlı olmalı. Dördüncü bir eleman olsaydı da olmazdı.');
      return (x.tip === 'ucgen'
        ? p(`${x.ad}: ${rs.join(', ')}`, 'k1-hukum') + p(`Kapalı bir halka. Devrenin kalanına yalnız **${[...x.u].join(', ')}** uçlarından bağlı.`) + p('Yıldıza çevrilince üç uç yerinde kalır, ortada yeni bir **n** noktası doğar.')
        : p(`Merkezi ${x.m} olan yıldız: ${rs.join(', ')}`, 'k1-hukum') + p(`Üçünün birer ucu **${x.m}**'de birleşiyor, başka eleman yok. Dışarı çıkan uçlar: **${[...x.u].join(', ')}**.`) + p(`Üçgene çevrilince **${x.m} noktası kaybolur**.`)) +
        p(`Dışarıda kalanlar: ${dis}. Bunların akımı ve gerilimi dönüşümden etkilenmez. Sorulan direnç bunlardan biriyse bu seçim uygundur.`, 'k1-not');
    }
    kur();
  };

  // ---------------------------------------------------------------- 2) üçgen ↔ yıldız
  const RU = ['1', '2', '3'];
  const RY = ['a', 'b', 'c'];
  // Yıldız kolu k (a, b, c) için değen üçgen dirençleri ve değmeyen; üçgen direnci k için uç kolları ve karşıdaki (dizin)
  const DEGEN = [[0, 1, 2], [1, 2, 0], [0, 2, 1]];
  const KARSI = [[0, 2, 1], [0, 1, 2], [1, 2, 0]];
  const KOSE = [['a', 'c'], ['a', 'b'], ['b', 'c']];
  V.reg.ucgenYildiz = function (host) {
    const c = D.kart(host, 'Üçgen ve yıldız arasında iki yönlü hesap', 'k5');
    let yon = 'uy';
    let gir = [6, 18, 12];
    let olc = 'ab';
    let son = null; // {k, once} son kaydırılan
    let not = '';
    const sy = D.secim(c, 'Dönüşüm yönü', [['uy', 'Δ → Y'], ['yu', 'Y → Δ']], 'uy', (k) => {
      if (k === yon) return;
      const v = k === 'yu' ? yildizYap(gir) : ucgenYap(gir);
      const y = v.map((x) => Math.min(60, Math.max(1, Math.round(x))));
      not = v.every((x, j) => Math.abs(x - y[j]) < 1e-9)
        ? 'Az önce **bulduğun** üç değer şimdi **verilen** oldu. Hesap seni başladığın dirençlere geri götürüyor.'
        : 'Kaydırıcı 1 ile 60 arasında tam sayı alır. Bulunan değerler buna yuvarlandı, bu yüzden dönüş tam eski sayıları vermez.';
      yon = k;
      kur(y);
    });
    const sahne = el('div', 'viz-stage k1-sahne');
    const r = el('div', 'viz-row k1-sat', '<span class="viz-lbl">Ölç</span>');
    const kay = el('div', 'k1-kaylar');
    const ac = D.canli();
    const r2 = el('div', 'viz-row k1-sat', '<span class="viz-lbl">Örnekler</span>');
    c.append(sahne, r, kay, ac, r2);
    const bo = cipler(r, [['ab', 'a–b'], ['bc', 'b–c'], ['ac', 'c–a']], (k) => {
      olc = k;
      not = '';
      ciz();
    });
    let ks = [];
    const ornek = (t, y, v) =>
      D.dugme(r2, t, () => {
        yon = y;
        sy(y);
        not = '';
        kur(v);
      });
    ornek('Δ 6, 18, 12', 'uy', [6, 18, 12]);
    ornek('Δ 10, 15, 25', 'uy', [10, 15, 25]);
    ornek('Δ 9, 9, 9', 'uy', [9, 9, 9]);
    ornek('Y 2, 4, 8', 'yu', [2, 4, 8]);
    D.dugme(r2, 'Üçünü eşitle', () => {
      not = '';
      kur(Array(3).fill(Math.round((gir[0] + gir[1] + gir[2]) / 3)));
    }, 'primary-soft');
    function kur(v) {
      gir = v.slice();
      son = null;
      kay.innerHTML = '';
      ks = gir.map((x, k) => {
        const ad = yon === 'uy' ? `R_${RU[k]} (${KOSE[k].join('–')})` : `R_${RY[k]} (${RY[k]} ucunda)`;
        const s = D.kaydir(kay, ad, { min: 1, max: 60, val: x, yaz: (z) => say(z) + ' Ω' }, (z) => {
          if (!son || son.k !== k) son = { k, once: gir.slice() };
          gir[k] = z;
          not = '';
          ciz();
        });
        s.el.querySelector('.ad').innerHTML = H(ad);
        return s;
      });
      ciz();
    }
    function ciz() {
      const uy = yon === 'uy';
      const T = uy ? gir : ucgenYap(gir);
      const Y = uy ? yildizYap(gir) : gir;
      const S = T[0] + T[1] + T[2];
      const P = carpTop(Y);
      // Ölçüm: doğrudan kenar k, öbür iki kenar seri
      const k = ['ac', 'ab', 'bc'].indexOf(olc);
      const [q, w] = [0, 1, 2].filter((x) => x !== k);
      const [y1, y2, bos] = KARSI[k];
      const Ro = Y[y1] + Y[y2];
      const h1 = 14 + 44 * (Ro / T[k]);
      const h2 = 14 + 44 * (Ro / (T[q] + T[w]));
      const ad = (n, x) => [`R_${n}`, `${say(x)} Ω`];
      // Kenarlar: 0 = a→c, 1 = a→b, 2 = c→b. Akım ölçülen çiftin ilk ucundan girer.
      const hz = { ab: [h2, h1, h2], bc: [h2, -h2, -h1], ac: [h1, h2, -h2] }[olc];
      const yh = { ab: [58, 0, 58], bc: [0, -58, 58], ac: [58, 58, 0] }[olc]; // üst, sol, sağ (yıldız: a→n, n→c, n→b)
      if (olc === 'bc') yh[1] = 58, yh[2] = -58;
      const uz = olc === 'ac' ? 'c–a' : `${olc[0]}–${olc[1]}`;
      const cu = uy ? 'kir' : 'tur';
      const us = ucgenCiz(['a', 'c', 'b'], {
        sol: { cls: cu, ad: ad(1, T[0]), hiz: hz[0] },
        sag: { cls: cu, ad: ad(2, T[1]), hiz: hz[1] },
        alt: { cls: cu, ad: `R_3 = ${say(T[2])} Ω`, hiz: hz[2] },
      }, olc, `Üçgen: R1 ${say(T[0])}, R2 ${say(T[1])}, R3 ${say(T[2])} ohm`);
      const kc = (j) => 'yes' + (j === bos ? ' sol2' : '');
      const ys = yildizCiz(['a', 'c', 'b'], {
        ust: { cls: kc(0), ad: ad('a', Y[0]), hiz: yh[0] },
        sol: { cls: kc(2), ad: ad('c', Y[2]), hiz: yh[1] },
        sag: { cls: kc(1), ad: ad('b', Y[1]), hiz: yh[2] },
      }, olc, `Yıldız: Ra ${say(Y[0])}, Rb ${say(Y[1])}, Rc ${say(Y[2])} ohm`);
      const o1 = p(`${uz}: ${say(T[k])} ∥ (${say(T[q])} + ${say(T[w])}) ${esY(par(T[k], T[q] + T[w]), ...T).replace(/([=≈]) (.*)/, '$1 **$2 Ω**')}`, 'k5-olc');
      const o2 = p(`${uz}: ${say(Y[y1])} + ${say(Y[y2])} ${esY(Ro, Y[y1], Y[y2]).replace(/([=≈]) (.*)/, '$1 **$2 Ω**')}`, 'k5-olc');
      const f1 = `<div><h4 class="${cu}">Üçgen ${uy ? '(verilen)' : '(bulunan)'}</h4>${us}${o1}</div>`;
      const f2 = `<div><h4 class="yes">Yıldız ${uy ? '(bulunan)' : '(verilen)'}</h4>${ys}${o2}</div>`;
      sahne.innerHTML = `<div class="k5-sekil">${uy ? f1 + f2 : f2 + f1}</div>`;
      bo.forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === olc));
      let li;
      if (uy)
        li = [`Σ = ${gir.map(say).join(' + ')} = **${say(S)} Ω**`].concat(
          Y.map((x, j) => {
            const [m, n] = DEGEN[j];
            return `R_${RY[j]} = ${say(gir[m])} · ${say(gir[n])} / ${say(S)} = ${say(gir[m] * gir[n])} / ${say(S)} ${es(x)} Ω   (${RY[j]}'${{ a: 'ya', b: 'ye', c: 'ye' }[RY[j]]} değen ${say(gir[m])} ve ${say(gir[n])})`;
          }));
      else
        li = [`P = R_a·R_b + R_b·R_c + R_a·R_c = ${say(gir[0] * gir[1])} + ${say(gir[1] * gir[2])} + ${say(gir[0] * gir[2])} = **${say(P)}**`].concat(
          T.map((x, j) => `R_${RU[j]} = ${say(P)} / ${say(gir[KARSI[j][2]])} ${es(x)} Ω   (${KOSE[j].join('–')} arasında, karşısında ${RY[KARSI[j][2]]})`));
      let t = `<ul class="k5-hes">${li.map((x) => `<li>${H(x).replace(/ {3}(\(.*\))$/, ' <small>$1</small>')}</li>`).join('')}</ul>`;
      t += p(`${uz} arasında iki kutu da **${say(Ro)} Ω** gösteriyor. Yıldızda R_${RY[bos]} kolunun ucu boşta, ondan akım geçmez ve ölçüme girmez.`);
      t += p(neden(uy, T, Y, S), 'k1-not');
      ac.innerHTML = t;
    }
    function neden(uy, T, Y) {
      if (not) return not;
      const esit = gir[0] === gir[1] && gir[1] === gir[2];
      if (esit) return uy ? `Üçü eşit: **3'e böl**. ${say(gir[0])} / 3 ${es(gir[0] / 3)} Ω. Yıldız dirençleri küçülür.` : `Üçü eşit: **3 ile çarp**. 3 · ${say(gir[0])} = ${say(3 * gir[0])} Ω. Üçgen dirençleri büyür.`;
      if (son && gir[son.k] !== son.once[son.k]) {
        const art = gir[son.k] > son.once[son.k];
        const f = art ? 'büyüttün' : 'küçülttün';
        const b = art ? 'büyüdü' : 'küçüldü';
        const t = art ? 'küçüldü' : 'büyüdü';
        const k = son.k;
        if (uy) {
          const dg = [0, 1, 2].filter((j) => DEGEN[j].indexOf(k) < 2);
          const kl = DEGEN.findIndex((x) => x[2] === k);
          return `R_${RU[k]}'${EKI[RU[k]]} ${f}: R_${RY[dg[0]]} ve R_${RY[dg[1]]} ${b}, **R_${RY[kl]} ${t}**. R_${RU[k]} ${RY[kl]}'${{ a: 'ya', b: 'ye', c: 'ye' }[RY[kl]]} değmiyor, onun formülünde yalnız paydada duruyor.`;
        }
        const dg = [0, 1, 2].filter((j) => KARSI[j].indexOf(k) < 2);
        const kl = KARSI.findIndex((x) => x[2] === k);
        return `R_${RY[k]}'${EKI[RY[k]]} ${f}: ${RY[k]} ucundaki R_${RU[dg[0]]} ve R_${RU[dg[1]]} ${b}, **R_${RU[kl]} ${t}**. R_${RU[kl]} ${RY[k]}'${{ a: 'nın', b: 'nin', c: 'nin' }[RY[k]]} karşısında, P'yi R_${RY[k]}'${{ a: 'ya', b: 'ye', c: 'ye' }[RY[k]]} bölerek bulunuyor.`;
      }
      return uy
        ? `Beş saniyelik kontrol: her yıldız direnci, o uca değen iki dirençten de küçük. R_a = ${say(Y[0])}, değenler ${say(T[0])} ve ${say(T[1])}.`
        : `Beş saniyelik kontrol: üçgen direnci, iki ucundaki yıldız dirençlerinin toplamından bile büyük. R_1 = ${say(T[0])}, toplam ${say(Y[0])} + ${say(Y[2])} = ${say(Y[0] + Y[2])}.`;
    }
    kur(gir);
  };

  // ---------------------------------------------------------------- 3) antrenman
  const UCLU = [[6, 18, 12], [4, 8, 4], [30, 50, 20], [20, 50, 30], [18, 12, 6], [5, 10, 10]];
  const YE = { a: 'ya', b: 'ye', c: 'ye' };
  const KENAR = [['sol', 'Sol kenar', 0, 1], ['sag', 'Sağ kenar', 0, 2], ['alt', 'Alt kenar', 1, 2]];
  // Soru ve şıkları üretir. uy: Δ→Y mi, h: köşe harfleri, k: istenen direncin dizini
  function soruUret(uy, T, h, k) {
    const Y = yildizYap(T);
    const q = { uy, T, Y, h, k, u: [] };
    if (uy) {
      const [m, n, d] = DEGEN[k];
      const S = T[0] + T[1] + T[2];
      const [x, y, z] = [T[m], T[n], T[d]];
      Object.assign(q, { S, dogru: Y[k], ad: `R_${RY[k]}` });
      q.u = [
        [(x * y) / (x + y), `Paydaya yalnız ${x} + ${y} = ${x + y} yazdın. O **paralel** formülü. Dönüşümde payda **üçünün** toplamıdır: ${S}.`],
        [(x * z) / S, `${z} Ω, ${RY[k]}'${YE[RY[k]]} değmiyor. Paya yalnız değen ikisi çarpılır: ${x} · ${y}.`],
        [(y * z) / S, `${z} Ω, ${RY[k]}'${YE[RY[k]]} değmiyor. Paya yalnız değen ikisi çarpılır: ${x} · ${y}.`],
        [S, `${S}, üç direncin toplamı Σ. O yalnız **payda**; üstte ${x} · ${y} olmalı.`],
        [x * y, `${x * y} yalnız **pay**. Üçünün toplamına (${S}) bölmedin.`],
        [x + y, `${x} + ${y} yalnız değen ikisinin toplamı. Bu ikisi çarpılır, sonra **üçünün** toplamına (${S}) bölünür.`],
      ];
      q.hesap = `${q.ad} = ${x} · ${y} / (${T.join(' + ')}) = ${x * y} / ${S} = **${say(q.dogru)} Ω**`;
    } else {
      const [m, n, w] = KARSI[k];
      const P = carpTop(Y);
      const [x, y, z] = [Y[m], Y[n], Y[w]];
      Object.assign(q, { P, dogru: T[k], ad: `R_${RU[k]}` });
      q.u = [
        [P / x, `${say(x)} Ω bu dirence **değen** ${RY[m]} kolu. Değene değil, **karşıdakine** bölünür: ${say(z)}.`],
        [P / y, `${say(y)} Ω bu dirence **değen** ${RY[n]} kolu. Değene değil, **karşıdakine** bölünür: ${say(z)}.`],
        [P, `${say(P)}, ikili çarpımların toplamı P. Karşıdaki dirence (${say(z)}) bölmedin.`],
        [x + y, `${say(x)} + ${say(y)} yalnız iki kolun toplamı. Üçgen direnci bundan **her zaman büyüktür**.`],
        [(x * y) / (x + y + z), `Bu öbür yönün (Δ → Y) formülü. Y → Δ'da dirençler **büyür**.`],
        [x + y + z, `Üç kolun toplamı burada işe yaramaz, o Δ → Y'nin paydasıdır. Y → Δ'da pay P = ${say(P)}, payda karşıdaki ${say(z)}.`],
      ];
      q.hesap = `P = ${say(Y[0] * Y[1])} + ${say(Y[1] * Y[2])} + ${say(Y[0] * Y[2])} = ${say(P)},  ${q.ad} = ${say(P)} / ${say(z)} = **${say(q.dogru)} Ω**`;
    }
    const g = new Set([say(q.dogru)]);
    q.u = q.u.filter(([x]) => !g.has(say(x)) && g.add(say(x))).slice(0, 3);
    return q;
  }
  V.k5.soruUret = soruUret;
  V.reg.donusumAntrenman = function (host) {
    const c = D.kart(host, 'Değen ikisi ve karşıdaki antrenmanı', 'k5 k5-ant');
    const ust = el('div', 'k1-bas', '<b></b><span class="k1-puan"></span>');
    const bas = ust.querySelector('b');
    const puan = ust.querySelector('.k1-puan');
    const iki = el('div', 'k1-iki');
    const sol = el('div', 'viz-stage k1-sahne');
    const sag = D.canli();
    iki.append(sol, sag);
    const r = el('div', 'viz-row k1-sat');
    c.append(ust, iki, r);
    let q;
    let asama;
    let sec;
    let temiz;
    let ilk;
    let top = 0;
    let dogru = 0;
    let onceki = '';
    const kenarNo = (j) => KOSE.findIndex((x) => x.includes(q.h[KENAR[j][2]]) && x.includes(q.h[KENAR[j][3]])); // çizimdeki kenar → R dizini
    const hedefler = () => (q.uy ? DEGEN[q.k].slice(0, 2) : [KARSI[q.k][2]]);
    function yeni() {
      let a;
      do a = [Math.random() < 0.5, rnd(UCLU), Math.floor(Math.random() * 3)];
      while (a.join() === onceki);
      onceki = a.join();
      q = soruUret(a[0], a[1], top ? kar(['a', 'b', 'c']) : ['a', 'c', 'b'], a[2]);
      q.sik = kar([[q.dogru, ''], ...q.u]);
      asama = 1;
      sec = [];
      temiz = true;
      ilk = '';
      ciz();
    }
    function sahne() {
      const son = asama > 1;
      const hd = hedefler();
      if (q.uy) {
        const e = {};
        KENAR.forEach(([ad], j) => {
          const n = kenarNo(j);
          e[ad] = { ad: `${q.T[n]} Ω`, cls: son ? (hd.includes(n) ? 'par' : 'sol2') : sec.includes(n) ? 'par' : '' };
        });
        const hk = asama === 1 ? hedef(U, L, 0) + hedef(U, G, 1) + hedef(L, G, 2) : '';
        return ucgenCiz(q.h, e, RY[q.k], `Üçgen; üst köşe ${q.h[0]}, sol ${q.h[1]}, sağ ${q.h[2]}. ` + KENAR.map(([, ad], j) => `${ad} ${q.T[kenarNo(j)]} ohm`).join(', '), hk);
      }
      const e = {};
      ['ust', 'sol', 'sag'].forEach((ad, j) => {
        const n = RY.indexOf(q.h[j]);
        e[ad] = { ad: `${say(q.Y[n])} Ω`, cls: 'yes' + (son && hd.includes(n) ? ' par' : '') };
      });
      // Etiketler kesikli çizgiden kaçar: yan kollarınki içeride, üst kolunki çizginin öbür yanında
      e.sol.yer = [115, 124, 'middle'];
      e.sag.yer = [185, 124, 'middle'];
      if (!KOSE[q.k].includes(q.h[1])) e.ust.yer = [130, 80, 'end'];
      const hk = asama === 1 ? hedef(M, U, 0) + hedef(M, L, 1) + hedef(M, G, 2) : '';
      // İstenen üçgen kenarı kesikli çizgiyle
      const uc = KOSE[q.k].map((x) => [U, L, G][q.h.indexOf(x)]);
      return yildizCiz(q.h, e, KOSE[q.k], `Yıldız; üst uç ${q.h[0]}, sol ${q.h[1]}, sağ ${q.h[2]}. ` + q.h.map((x) => `${x} kolu ${say(q.Y[RY.indexOf(x)])} ohm`).join(', '), `<path class="dv-bag" d="M${uc[0]} L${uc[1]}"/>` + hk);
    }
    function ciz() {
      const odak = r.contains(document.activeElement);
      sol.innerHTML = sahne();
      puan.textContent = top ? `Doğru: ${dogru} / ${top}` : '';
      bas.innerHTML = H(q.uy ? `Δ → Y: R_${RY[q.k]} kaç Ω?` : `Y → Δ: ${KOSE[q.k].join('–')} arasındaki R_${RU[q.k]} kaç Ω?`);
      if (asama === 1) {
        r.innerHTML = '';
        const ad = q.uy ? KENAR.map(([, t], j) => [j, `${t}: ${q.T[kenarNo(j)]} Ω`]) : q.h.map((x, j) => [j, `${x} ucu`]);
        cipler(r, ad, bir);
        sag.innerHTML = p('**1. basamak: yerini bul**') + p(q.uy ? `**${RY[q.k]}** ucuna hangi iki direnç **değiyor**? İkisini de seç.` : `Kesikli çizgi aranan direncin yeri. Onun **karşısında** hangi uç var?`) +
          p(q.uy ? 'Yıldız uca değer: değen ikisini çarpacaksın.' : 'Üçgen karşıya bakar: karşıdakine böleceksin.', 'k1-kck') + (top ? p('Harflerin yeri değişebilir. Yerine bak, ezberden seçme.', 'k1-kck') : '');
        isaretle();
      } else if (asama === 2) {
        r.innerHTML = '';
        cipler(r, q.sik.map(([x], j) => [j, `${say(x)} Ω`]), ikinci);
        sag.innerHTML = ilk + p('**2. basamak: hesapla**') + p(q.uy ? 'Değen ikisini çarp, üçünün toplamına böl.' : 'İkili çarpımları topla, karşıdakine böl.');
      }
      if (odak && asama < 3) r.querySelector('button').focus();
    }
    const isaretle = () => r.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', q.uy && sec.includes(kenarNo(+b.dataset.v))));
    function bir(j) {
      if (asama !== 1) return;
      j = +j;
      const hd = hedefler();
      if (q.uy) {
        const n = kenarNo(j);
        sec = sec.includes(n) ? sec.filter((x) => x !== n) : [...sec, n];
        if (sec.length < 2) {
          sol.innerHTML = sahne();
          return isaretle();
        }
      } else sec = [RY.indexOf(q.h[j])];
      const d = sec.every((x) => hd.includes(x));
      if (!d) temiz = false;
      if (q.uy) {
        const u = RY[q.k];
        const z = q.T[DEGEN[q.k][2]];
        ilk = p(d ? 'Doğru.' : 'Değil.', 'k1-hukum ' + (d ? 'ak' : 'pa')) + p(`${u}'${YE[u]} değenler: **${hd.map((x) => q.T[x] + ' Ω').join(' ve ')}**. Kalan ${z} Ω öbür iki ucun arasında, yalnız toplama girer.`);
      } else {
        const w = RY[hd[0]];
        ilk = p(d ? 'Doğru.' : 'Değil.', 'k1-hukum ' + (d ? 'ak' : 'pa')) + p(`Aranan direnç ${KOSE[q.k][0]} ile ${KOSE[q.k][1]} arasında. Değmediği uç **${w}**, karşıdaki kol **${say(q.Y[hd[0]])} Ω**.`);
      }
      asama = 2;
      ciz();
    }
    function ikinci(j) {
      if (asama !== 2) return;
      const [x, ned] = q.sik[+j];
      const d = x === q.dogru;
      if (!d) temiz = false;
      asama = 3;
      top++;
      if (temiz) dogru++;
      r.querySelectorAll('button').forEach((b, k) => {
        b.disabled = true;
        if (q.sik[k][0] === q.dogru) b.classList.add('dogru');
        else if (k === +j) b.classList.add('yanlis');
      });
      sag.innerHTML = p(d ? 'Doğru' : 'Yanlış', 'k1-hukum ' + (d ? 'ak' : 'pa')) + (d ? '' : p(ned, 'k1-not')) + p(q.hesap, 'k1-h') +
        p(q.uy ? `Kontrol: ${say(q.dogru)}, değen ikisinden de küçük.` : `Kontrol: ${say(q.dogru)}, iki ucundaki kolların toplamından (${say(q.Y[KARSI[q.k][0]] + q.Y[KARSI[q.k][1]])}) büyük.`, 'k1-kck') +
        (d && !temiz ? p('Sayı doğru, ama ilk basamakta yanıldığın için puana yazılmadı.', 'k1-kck') : '');
      puan.textContent = `Doğru: ${dogru} / ${top}`;
      D.dugme(r, 'Sıradaki soru', yeni, 'primary').focus({ preventScroll: true });
    }
    sol.addEventListener('click', (e) => {
      const t = e.target.closest('[data-r]');
      if (t) bir(t.dataset.r);
    });
    yeni();
  };

  // ---------------------------------------------------------------- 4) köprüde dönüşüm, adım adım
  const SORU = {
    s51: { ad: 'Soru 5.1', V: 36, R: [6, 18, 12, 4, 6], rd: 5, r: 'kΩ', a: 'mA', I: 'I_1', Ic: 'I_o' },
    i51: { ad: 'İkiz 5.1', V: 40, R: [4, 8, 4, 3, 10], rd: 5, r: 'kΩ', a: 'mA', I: 'I_1', Ic: 'I_o' },
    s52: { ad: 'Soru 5.2', V: 50, R: [30, 50, 20, 14, 10], rd: 0, r: 'Ω', a: 'A', I: 'I', Ic: 'I_c' },
  };
  V.k5.SORU = SORU;
  function kareAna(q) {
    const h = soruCoz(q);
    const [r1, r2, r3, r4, r5] = q.R;
    const kr = h.Vc - h.Vb;
    const yon = kr > 0 ? 'c\'den b\'ye' : 'b\'den c\'ye';
    const i1 = (h.Va - h.Vc) / r1;
    const i2 = (h.Va - h.Vb) / r2;
    const i3 = Math.abs(kr) / r3;
    const hes = [
      [2, `Σ = ${r1} + ${r2} + ${r3} = ${h.S} ${q.r}`],
      [3, `R_a = ${r1} · ${r2} / ${h.S} ${es(h.Ra)} ${q.r}`],
      [4, `R_b = ${r2} · ${r3} / ${h.S} ${es(h.Rb)} ${q.r}`],
      [5, `R_c = ${r1} · ${r3} / ${h.S} ${es(h.Rc)} ${q.r}`],
      [7, `sol kol: R_c + ${r4} ${es(h.sol)} ${q.r}`],
      [7, `sağ kol: R_b + ${r5} ${es(h.sag)} ${q.r}`],
      [8, `${say(h.sol)} ∥ ${say(h.sag)} ${es(h.pr)} ${q.r}`],
      [9, `R_eş = ${say(h.Ra)} + ${say(h.pr)}${q.rd ? ' + ' + q.rd : ''} ${es(h.Res)} ${q.r}`],
      [9, `${q.I} = ${q.V} / ${say(h.Res)} ${es(h.I1)} ${q.a}`],
      [10, `${q.Ic} = ${say(h.I1)} · ${say(h.sag)} / ${say(h.sol + h.sag)} ${es(h.Io)} ${q.a}`],
      [10, `I_b = ${say(h.I1)} − ${say(h.Io)} ${es(h.Ib)} ${q.a}`],
      [11, `V_c = ${say(h.Vd)} + ${r4} · ${say(h.Io)} ${es(h.Vc)} V`],
      [11, `V_b = ${say(h.Vd)} + ${r5} · ${say(h.Ib)} ${es(h.Vb)} V`],
      [11, `köprü: ${say(Math.abs(kr))} / ${r3} ${es(i3)} ${q.a}, ${yon}`],
    ];
    const secme = q.rd
      ? `Üst üçgeni (R_1, R_2, R_3) seçtik. Sorulan ${q.Ic}, R_4'ten geçiyor ve R_4 bu üçgenin **dışında**. Dönüşüm onun akımını değiştirmez.`
      : `Üst üçgeni (R_1, R_2, R_3) seçtik. Sorulan ${q.I} kaynak kolunda, üçgenin **dışında**. Toplam da ${h.S}, bölmeler kolay.`;
    const m = [
      `**1. Bak.** Her noktada üç eleman birleşiyor. Seri ya da paralel çift **yok**, küçültmeye başlayamıyoruz.`,
      `**2. Seç.** ${secme}`,
      `**3. Çevir.** Önce payda. Üç dirençten toplam Σ = **${h.S} ${q.r}**. Üç formülde de aynı, bir kez hesaplanır.`,
      `**R_a:** a'ya değen iki direnç ${r1} ve ${r2}. Çarp, ${h.S} ile böl: **${say(h.Ra)} ${q.r}**.`,
      `**R_b:** b'ye değen iki direnç ${r2} ve ${r3}. Çarp, ${h.S} ile böl: **${say(h.Rb)} ${q.r}**.`,
      `**R_c:** c'ye değen iki direnç ${r1} ve ${r3}. Çarp, ${h.S} ile böl: **${say(h.Rc)} ${q.r}**.`,
      `**4. Yeniden çiz.** Üçgen gitti, ortada n doğdu. a, b, c, d **yerinden oynamadı**. Dışarıdan bakan için hiçbir şey değişmedi: üç uçtaki gerilim ve akımlar aynı.`,
      `**5. Küçült.** c'de artık yalnız iki eleman var: R_c ile R_4 **seri**. b'de de R_b ile R_5 **seri**. Kilit açıldı.`,
      `İki kolun üst ucu n'de, alt ucu d'de: **paralel**. ${say(h.sol)} ∥ ${say(h.sag)} ${es(h.pr)} ${q.r}.`,
      `Kalanların hepsi seri. R_eş ${es(h.Res)} ${q.r}, kaynak akımı **${q.I} ${es(h.I1)} ${q.a}**.`,
      `**6. Geri dön.** Akım n'de ikiye ayrılıyor. Bir kolun akımı için üste **öbür** kolun direnci yazılır: **${q.Ic} ${es(h.Io)} ${q.a}**, I_b ${es(h.Ib)} ${q.a}.`,
      `**Özgün devre.** a, b, c, d gerilimleri iki devrede aynı. Silinen dirençlerin akımı bunlardan bulunur: ${say(i1)} + ${say(i2)} = ${say(i1 + i2)} ${q.a}, yani R_a'nın akımı ikisinin **toplamıydı**. Köprüden ${say(i3)} ${q.a} geçiyor, ${yon}.`,
    ];
    return m.map((x, k) => ({ msg: H(x), k, h, hes, q, yol: 'ana' }));
  }
  function kareObur(q) {
    const h = soruCoz(q);
    const [r1, r2, r3, r4, r5] = q.R;
    const hes = [
      [2, `P = ${r1}·${r3} + ${r3}·${r4} + ${r1}·${r4} = ${h.P}`],
      [3, `R_ab = ${h.P} / ${r4} ${es(h.Rab)} ${q.r}`],
      [4, `R_bd = ${h.P} / ${r1} ${es(h.Rbd)} ${q.r}`],
      [5, `R_ad = ${h.P} / ${r3} ${es(h.Rad)} ${q.r}`],
      [7, `a–b: ${say(h.Rab)} ∥ ${r2} ${esY(h.ab, h.Rab)} ${q.r}`],
      [7, `b–d: ${say(h.Rbd)} ∥ ${r5} ${esY(h.bd, h.Rbd)} ${q.r}`],
      [8, `seri: ${say(h.ab)} + ${say(h.bd)} ${es(h.seri)} ${q.r}`],
      [8, `a–d: ${say(h.seri)} ∥ ${say(h.Rad)} ${es(h.ad)} ${q.r}`],
      [9, `R_eş = ${say(h.ad)}${q.rd ? ' + ' + q.rd : ''} ${q.rd ? es(h.Res) + ' ' : ''}${q.r}`],
      [9, `${q.I} = ${q.V} / ${say(h.Res)} ${es(h.I1)} ${q.a}`],
      [10, `V_ad = ${say(h.I1)} · ${say(h.ad)} ${es(h.Uad)} V`],
      [10, `R_ad akımı: ${say(h.Uad)} / ${say(h.Rad)} ${es(h.iad)} ${q.a}`],
      [10, `R_bd akımı ${es(h.ibd)} ${q.a}`],
      [10, `${q.Ic} = ${say(h.iad)} + ${say(h.ibd)} ${es(h.iad + h.ibd)} ${q.a}`],
    ];
    const m = [
      `Aynı köprü, **öbür yol**. Seri ya da paralel çift yok, ama yıldız da var.`,
      `**Seç.** c noktasına yalnız üç direnç bağlı: R_1, R_3, R_4. Merkezi c olan bir **yıldız**. Uçları a, b ve d.`,
      `**Çevir.** Önce pay. İkili çarpımların toplamı P = **${h.P}**. Üç formülde de aynı.`,
      `**a–b arası:** karşısında d kolu (R_4 = ${r4}) var. P'yi ona böl: **${say(h.Rab)} ${q.r}**.`,
      `**b–d arası:** karşısında a kolu (R_1 = ${r1}) var. P'yi ona böl: **${say(h.Rbd)} ${q.r}**.`,
      `**a–d arası:** karşısında b kolu (R_3 = ${r3}) var. P'yi ona böl: **${say(h.Rad)} ${q.r}**.`,
      `**Yeniden çiz.** c noktası **kayboldu**, a, b ve d yerinde. Dirençler büyüdü. Dışarıdan bakan için hiçbir şey değişmedi.`,
      `**Küçült.** R_ab ile R_2 aynı iki noktada (a, b): **paralel**. R_bd ile R_5 de (b, d): **paralel**.`,
      `Bulunan iki direnç b'de **seri**: ${say(h.seri)} ${q.r}. Bu kol, a–d arasındaki R_ad ile **paralel**: ${say(h.ad)} ${q.r}.`,
      `R_eş ${es(h.Res)} ${q.r}, **${q.I} ${es(h.I1)} ${q.a}**. Üst üçgenle bulduğumuzun aynısı.`,
      `**Geri dön.** R_4 silindi, akımı doğrudan okunmaz. d'ye R_ad ve R_bd'den gelen akımların **toplamıdır**: ${q.Ic} ${es(h.iad + h.ibd)} ${q.a}.`,
      `**Özgün devre.** İki yol da aynı akımları verdi, öyleyse ikisi de doğru. Fark yalnız işlem yükü: bu yolda P = ${h.P} ve ${tam(h.Rab) && tam(h.Rbd) && tam(h.Rad) ? 'daha büyük dirençler' : 'kesirli dirençler'} vardı.`,
    ];
    return m.map((x, k) => ({ msg: H(x), k, h, hes, q, yol: 'obur' }));
  }
  V.k5.kareler = { ana: kareAna, obur: kareObur };

  function sahneKopru(f, oyna) {
    const { q, h, k } = f;
    const ana = f.yol === 'ana';
    const hiz = (i) => (i ? 12 + (46 * Math.abs(i)) / h.I1 : 0) * (i < 0 ? -1 : 1);
    const et = (n, v) => `R_${n} = ${say(v)} ${q.r}`;
    const akar = k >= 9;
    const kr = h.Vc - h.Vb;
    const ozg = [(h.Va - h.Vc) / q.R[0], (h.Va - h.Vb) / q.R[1], kr / q.R[2], h.Io, h.Ib];
    let o = cevre({ V: q.V + ' V', rd: q.rd ? `${q.rd} ${q.r}` : '', hiz: akar ? hiz(h.I1) : 0, I: q.I + (akar ? ` = ${say(h.I1)} ${q.a}` : '') });
    const kol = (n, cls, ek, i) => kolu(n, { cls, ad: [et(n, q.R[n - 1])].concat(ek ? [[ek, 'dv-akim']] : []), hiz: i ? hiz(i) : 0 });
    let hrf = 'abcd';
    // Silinecek üçlü (kırmızı), hesaplanan için değen ikisi ya da karşıdaki parlar
    const sil = ana ? [1, 2, 3] : [1, 3, 4];
    const parlak = ana ? { 2: [1, 2, 3], 3: [1, 2], 4: [2, 3], 5: [1, 3] }[k] : { 2: [1, 3, 4], 3: [4], 4: [1], 5: [3] }[k];
    const ozgun = (kls) => [1, 2, 3, 4, 5].map((n) => kol(n, kls(n))).join('');
    if (k < 6) {
      if (k >= 1 && ana) o += `<polygon class="k5-alan" points="${[A, B, C].join(' ')}"/>`;
      o += ozgun((n) => (k >= 1 && sil.includes(n) ? 'kir' : '') + (parlak && parlak.includes(n) ? ' par' : ''));
    } else if (k === 11) {
      [1, 2, 4, 5].forEach((n) => (o += kol(n, '', `${{ 4: q.Ic + ' = ', 5: 'I_b = ' }[n] || ''}${say(ozg[n - 1])} ${q.a}`, ozg[n - 1])));
      o += kol(3, '', '', ozg[2]) + okBuyuk(kr > 0 ? 292 : 168, 150, kr > 0, 1) + D.yazi(230, 174, `${say(Math.abs(ozg[2]))} ${q.a}`, 'dv-akim');
      o += D.yazi(243, 17, `${say(h.Va)} V`, 'dv-k', 'start') + D.yazi(114, 130, `${say(h.Vc)} V`, 'dv-k', 'end') + D.yazi(345, 130, `${say(h.Vb)} V`, 'dv-k', 'start') + D.yazi(263, 270, `${say(h.Vd)} V`, 'dv-k', 'start');
    } else if (ana) {
      const ikili = k === 7 ? ' par' : '';
      const gel = (n) => ` style="transform-origin:${n[0]}px ${n[1]}px"`;
      if (k === 6 || k === 7 || k === 10) {
        if (k === 6) o += `<g class="k5-git">${sil.map((n) => kol(n, 'kir')).join('')}</g>`;
        const ak = k === 10;
        o += dir(A, N, { cls: 'yes k5-gel', ek: gel(A), ad: et('a', h.Ra), yer: [250, 74, 'start'], hiz: ak ? hiz(h.I1) : 0 });
        o += dir(N, B, { cls: 'yes k5-gel' + ikili, ek: gel(B), ad: et('b', h.Rb), yer: [280, 102, 'start'], hiz: ak ? hiz(h.Ib) : 0 });
        o += dir(N, C, { cls: 'yes k5-gel' + ikili, ek: gel(C), ad: et('c', h.Rc), yer: [180, 102, 'end'], hiz: ak ? hiz(h.Io) : 0 });
        o += kol(4, ikili, k === 7 ? `seri: ${say(h.sol)} ${q.r}` : ak ? `${q.Ic} = ${say(h.Io)} ${q.a}` : '', ak && h.Io) + kol(5, ikili, k === 7 ? `seri: ${say(h.sag)} ${q.r}` : ak ? `I_b = ${say(h.Ib)} ${q.a}` : '', ak && h.Ib);
      } else {
        hrf = 'ad';
        o += dir(A, N, { cls: 'yes', ad: et('a', h.Ra), yer: [250, 74, 'start'], hiz: akar ? hiz(h.I1) : 0 });
        if (k === 8) {
          o += D.tel([[130, 113], [330, 113]]) + D.tel([[130, 260], [330, 260]]);
          o += dir([130, 113], [130, 260], { cls: 'par', ad: ['sol kol', `${say(h.sol)} ${q.r}`], yer: [150, 178, 'start'] });
          o += dir([330, 113], [330, 260], { cls: 'par', ad: ['sağ kol', `${say(h.sag)} ${q.r}`], yer: [310, 178, 'end'] });
        } else o += dir(N, E, { ad: `${say(h.sol)} ∥ ${say(h.sag)} = ${say(h.pr)} ${q.r}`, yer: [250, 187, 'start'], hiz: hiz(h.I1) });
      }
      o += `<g class="k5-gel"${gel(N)}><circle class="k5-n" cx="${N[0]}" cy="${N[1]}" r="4.4"/>` + (k === 9 || k === 8 ? D.yazi(214, k === 8 ? 128 : 113, 'n', 'k5-ny') : D.yazi(230, 133, 'n', 'k5-ny')) + '</g>';
    } else {
      const gel = ` style="transform-origin:${C[0]}px ${C[1]}px"`;
      hrf = 'abd';
      const i2 = (h.Va - h.Vb) / q.R[1];
      const ak = k === 10;
      const ut = (n, v, ek) => [`R_${n}`, `${say(v)} ${q.r}`].concat(ek ? [[ek, 'dv-akim']] : []);
      if (k === 6 || k === 7 || ak) {
        if (k === 6) o += `<g class="k5-git">${sil.map((n) => kol(n, 'kir')).join('')}${D.dugum(...C)}${D.yazi(...HARF.c, 'c', 'dv-vur')}</g>`;
        const cl = 'tur' + (k === 7 ? ' par' : '');
        const iab = h.Isag - i2;
        o += `<g class="k5-gel"${gel}>` + D.tel([[230, 40], [230, 84]]) + D.tel([[290, 150], [330, 150]]) + D.tel([[230, 216], [230, 260]]) + D.tel([[120, 260], [230, 260]]);
        o += dir([120, 40], [120, 260], { cls: 'tur', ad: ut('ad', h.Rad, ak ? `${say(h.iad)} ${q.a}` : ''), yer: [104, ak ? 108 : 118, 'end'], hiz: ak ? hiz(h.iad) : 0 });
        o += dir([230, 84], [290, 150], { cls: cl, ad: ut('ab', h.Rab), yer: [232, 108, 'end'], hiz: ak ? hiz(iab) : 0 });
        o += dir([290, 150], [230, 216], { cls: cl, ad: ut('bd', h.Rbd, ak ? `${say(h.ibd)} ${q.a}` : ''), yer: [225, ak ? 170 : 178, 'end'], hiz: ak ? hiz(h.ibd) : 0 });
        o += D.dugum(120, 40) + D.dugum(290, 150) + '</g>';
        o += kol(2, k === 7 ? 'par' : '', k === 7 ? `a–b: ${say(h.ab)} ${q.r}` : '', ak && i2) + kol(5, k === 7 ? 'par' : '', k === 7 ? `b–d: ${say(h.bd)} ${q.r}` : '', ak && h.Ib);
      } else if (k === 8) {
        o += D.tel([[120, 260], [230, 260]]) + dir([120, 40], [120, 260], { cls: 'tur', ad: ut('ad', h.Rad), yer: [104, 118, 'end'] }) + D.dugum(120, 40);
        o += dir(A, B, { cls: 'par', ad: ['a–b', `${say(h.ab)} ${q.r}`], yer: [308, 80, 'start'] }) + dir(B, E, { cls: 'par', ad: ['b–d', `${say(h.bd)} ${q.r}`], yer: [308, 207, 'start'] });
      } else {
        hrf = 'ad';
        o += dir(A, E, { ad: [`a–d: ${say(h.seri)} ∥ ${say(h.Rad)}`, `= ${say(h.ad)} ${q.r}`], yer: [250, 142, 'start'], hiz: hiz(h.I1) });
      }
    }
    o += [...hrf].map(nokta).join('');
    return `<div class="${oyna ? 'k5-oyna' : ''}">${D.svg(KW, q.rd ? 336 : 316, o, `${q.ad} devresi, adım ${k + 1}`)}</div>`;
  }
  V.reg.kopruDonusum = function (host) {
    let yol = 'ana';
    let onceki = -1;
    const P = new V.Player(host, {
      views: Object.entries(SORU).map(([k, q]) => [k, q.ad]),
      stageClass: 'k1-sahne',
      legend: [['del', 'silinen üçlü'], ['done', 'gelen yıldız'], ['swap', 'gelen üçgen (öbür yol)'], ['cmp', 'şu an kullanılan / akım']],
      render(f, sure, P) {
        const oyna = f.k === 6 && sure > 0 && onceki === 5;
        onceki = f.k;
        const gor = f.hes.filter(([k]) => k <= f.k).length; // telefonda yalnız son beş satır görünür
        P.stage.innerHTML = `<div class="k1-tg"><div>${sahneKopru(f, oyna)}</div><ul class="k5-hes">${f.hes
          .map(([k, t], j) => `<li class="${k > f.k ? 'yok' : k === f.k ? 'simdi' : ''}${j < gor - 5 ? ' uzak' : ''}">${H(t)}</li>`)
          .join('')}</ul></div>`;
      },
    });
    P.card.classList.add('k1', 'k5', 'k5-buyuk');
    P.card.setAttribute('role', 'group');
    P.card.setAttribute('aria-label', 'Köprü devresini dönüşümle adım adım çözme');
    P.msg.setAttribute('aria-live', 'polite');
    P.delay = function () {
      return 6500 / [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5, 8][this.speed]; // açıklama okunacak kadar beklesin
    };
    const yukle = () => P.load((yol === 'ana' ? kareAna : kareObur)(SORU[P.view]));
    const eski = P.setView;
    P.setView = (k) => {
      eski(k);
      yukle();
    };
    const r = el('div', 'viz-row', '<span class="viz-lbl">Yol</span>');
    P.ops.append(r);
    D.secim(r, 'Çözüm yolu', [['ana', 'Üst üçgen → yıldız'], ['obur', 'c yıldızı → üçgen']], 'ana', (k) => {
      yol = k;
      yukle();
    });
    P.ops.append(el('span', 'viz-hint', 'Kutu seçiliyken ← → adım değiştirir, boşluk oynatır.'));
    yukle();
  };

  // ---------------------------------------------------------------- 5) dengeli köprü
  V.reg.dengeliKopru = function (host) {
    const c = D.kart(host, 'Dengeli köprü', 'k5 k5-den k5-buyuk');
    const U0 = 12;
    const R = [2, 4, 7, 3, 5];
    let hal = 'var'; // köprü: var | sok | tel
    let son = null; // {k, once: çözüm}
    const sahne = el('div', 'viz-stage k1-sahne');
    const cub = el('div', 'k1-cub');
    const ac = D.canli();
    const kay = el('div', 'k1-kaylar');
    const r = el('div', 'viz-row k1-sat');
    const tab = el('div', 'k5-tab');
    c.append(sahne, cub, ac, kay, r, tab);
    const dir3 = () => (hal === 'sok' ? Infinity : hal === 'tel' ? 0 : R[2]);
    const coz = (r3) => kopruCoz(U0, [R[0], R[1], r3, R[3], R[4]], 0);
    const ks = R.map((x, k) => {
      const s = D.kaydir(kay, `R_${k + 1}`, { min: 1, max: 12, val: x, yaz: (v) => say(v) + ' kΩ' }, (v) => {
        const ayni = son && son.k === k;
        const once = ayni ? son.once : coz(dir3());
        const ob = ayni ? son.eski : R[k];
        if (k === 2) hal = 'var';
        R[k] = v;
        son = { k, once, eski: ob };
        ciz();
      });
      s.el.querySelector('.ad').innerHTML = H(`R_${k + 1} (${['a–c', 'a–b', 'c–b, köprü', 'c–d', 'b–d'][k]})`);
      return s;
    });
    const bD = D.dugme(r, 'Dengele', () => {
      const v = (R[1] * R[3]) / R[0];
      const eski = R[4];
      R[4] = v;
      ks[4].set(v);
      const cik = ks[4].el.querySelector('output');
      cik.textContent = `${say(v)} kΩ${v > 12 || v < 1 ? ' (kaydırıcı dışında)' : ''}`;
      ks[4].el.querySelector('input').setAttribute('aria-valuetext', cik.textContent);
      son = { k: 'denge', eski };
      ciz();
    }, 'primary-soft');
    bD.title = 'R5\'i denge değerine getirir';
    const b3 = cipler(r, [['sok', 'R_3\'ü sök'], ['tel', 'R_3\'ü tel yap'], ['var', 'R_3 yerinde']], (k) => {
      const once = coz(dir3());
      hal = k;
      son = { k: 'hal', once };
      ciz();
    });
    function ciz() {
      const [r1, r2, r3, r4, r5] = R;
      const h = coz(dir3());
      const x = r1 * r5;
      const y = r2 * r4;
      const denge = Math.abs(x - y) < 1e-9;
      const cdenB = y > x;
      const i3 = denge ? 0 : h.i[2]; // tel iken dengede 0
      const hz = (i) => (i ? 10 + 14 * Math.min(6, Math.abs(i)) : 0) * (i < 0 ? -1 : 1);
      const et = (k) => `R_${k} = ${say(R[k - 1])} kΩ`;
      let o = cevre({ V: '12 V', hiz: hz(h.I), I: `${say(h.I)} mA` });
      [1, 2, 4, 5].forEach((k) => (o += kolu(k, { ad: [et(k), [`${say(h.i[k - 1])} mA`, 'dv-akim']], hiz: hz(h.i[k - 1]) })));
      if (hal === 'var') o += kolu(3, { ad: et(3), hiz: hz(i3), cls: denge ? 'sol2' : '' });
      else if (hal === 'tel') o += telAk(i3 < 0 ? [B, C] : [C, B], Math.abs(hz(i3))) + D.yazi(230, 134, 'R_3 yerine tel');
      else o += D.yazi(230, 134, 'R_3 sökük', 'dv-k');
      if (hal !== 'sok') {
        if (i3) o += okBuyuk(i3 > 0 ? 290 : 170, 150, i3 > 0, 0.75 + 1.1 * Math.min(1, Math.abs(i3) / 1.5));
        o += D.yazi(230, 174, `${say(Math.abs(i3))} mA`, 'dv-akim');
      }
      o += [...'abcd'].map(nokta).join('');
      // Yükseklik: iki su kulesi ve aralarındaki boru
      const yk = (v) => 246 - (196 * v) / U0;
      const [yc, yb] = [yk(h.Vc), yk(h.Vb)];
      let w = `<path class="dv-iz" d="M14,${yk(12)} H246 M14,246 H246"/>` + D.yazi(130, yk(12) - 14, 'a: 12 V', 'dv-k') + D.yazi(130, 262, 'd: 0 V', 'dv-k');
      w += `<rect class="k5-su" x="26" y="${yc}" width="58" height="${246 - yc}"/><rect class="k5-su" x="176" y="${yb}" width="58" height="${246 - yb}"/>`;
      w += `<line class="k5-boru ${hal === 'sok' ? 'yok' : ''}" x1="84" y1="${yc}" x2="176" y2="${yb}"/>`;
      if (hal !== 'sok' && i3) w += `<path class="dv-ok" d="M-9,-7 L9,0 L-9,7 Z" transform="translate(130,${(yc + yb) / 2}) rotate(${(Math.atan2(yb - yc, 92) * 180) / Math.PI + (i3 > 0 ? 0 : 180)})"/>`;
      const ey = (v) => Math.min(234, yk(v) + 15);
      w += D.yazi(55, ey(h.Vc), `${say(h.Vc)} V`, 'dv-ad') + D.yazi(205, ey(h.Vb), `${say(h.Vb)} V`, 'dv-ad') + D.yazi(55, 262, 'c', 'dv-vur') + D.yazi(205, 262, 'b', 'dv-vur');
      sahne.innerHTML = `<div class="k1-tg"><div>${D.svg(KW, 316, o, 'Köprü devresi, 12 V kaynak doğrudan a ile d arasında')}</div><div class="k5-kule">${D.svg(260, 276, w, `c noktası ${say(h.Vc)} volt, b noktası ${say(h.Vb)} volt`)}</div></div>`;
      const mx = Math.max(x, y);
      cub.innerHTML =
        `<div class="k1-cs"><span>${H('R_1 · R_5')}</span><div class="k1-ct"><i class="${denge ? 'ak' : 'gir'}" style="width:${(100 * x) / mx}%"></i></div><b>${say(x)}</b></div>` +
        `<div class="k1-cs"><span>${H('R_2 · R_4')}</span><div class="k1-ct"><i class="${denge ? 'ak' : 'gir'}" style="width:${(100 * y) / mx}%"></i></div><b>${say(y)}</b></div>`;
      let t = p(denge ? `Dengeli: R_1·R_5 = R_2·R_4 = ${say(x)}` : `Dengesiz: ${say(x)} ${x < y ? '<' : '>'} ${say(y)}`, 'k1-hukum ' + (denge ? 'ak' : 'pa'));
      if (denge) t += p('c ile b **aynı yükseklikte**. R_3\'ün uçları arasında gerilim yok, içinden akım geçmez. R_3\'ü sil ya da yerine tel koy, sonuç aynı.');
      else if (hal === 'sok') t += p(`R_2·R_4 ${cdenB ? 'büyük: **c daha yüksek**' : 'küçük: **b daha yüksek**'}. Köprü sökük olduğu için akım geçmiyor, ama taksan ${cdenB ? 'c\'den b\'ye' : 'b\'den c\'ye'} akardı.`);
      else if (hal === 'tel') t += p(`Tel, c ile b'yi **zorla** aynı yüksekliğe getirdi. İki çarpım eşit olmadığı için telden ${say(Math.abs(i3))} mA geçiyor, ${cdenB ? 'c\'den b\'ye' : 'b\'den c\'ye'}. Bu denge değildir.`);
      else t += p(cdenB ? 'R_2·R_4 büyük: **c daha yüksek**, köprü akımı **c\'den b\'ye** akar.' : 'R_1·R_5 büyük: **b daha yüksek**, köprü akımı **b\'den c\'ye** akar.');
      const nd = neden(h, denge);
      if (nd) t += p(nd, 'k1-not');
      ac.innerHTML = t;
      b3.forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === hal));
      const sat = [['sok', 'R_3 sökük', Infinity], ['var', `R_3 = ${say(r3)} kΩ`, r3], ['tel', 'R_3 yerine tel', 0]]
        .map(([k, ad, v]) => {
          const z = coz(v);
          return `<tr class="${k === hal ? 'simdi' : ''}"><th scope="row">${H(ad)}</th><td>${D.say(z.Rad, 3)}</td><td>${D.say(z.I, 3)}</td><td>${D.say(z.i[3], 3)}</td><td>${D.say(denge ? 0 : Math.abs(z.i[2]), 3)}</td></tr>`;
        })
        .join('');
      tab.innerHTML =
        `<table class="k1-tb"><thead><tr><th scope="col">Köprü</th><th scope="col">${H('R_eş (kΩ)')}</th><th scope="col">Kaynak (mA)</th><th scope="col">${H('R_4 (mA)')}</th><th scope="col">Köprü (mA)</th></tr></thead><tbody>${sat}</tbody></table>` +
        p(denge ? 'Üç satır da aynı. R_3\'ün değeri hiçbir şeyi değiştirmiyor.' : 'Satırlar farklı. Dengesiz köprüde R_3\'ü yok sayamazsın.', 'k1-kck');
    }
    // Yuvarlayınca aynı görünen iki sayıda basamağı artırır
    const git = (a, b, br) => {
      let n = 2;
      while (n < 5 && D.say(a, n) === D.say(b, n)) n++;
      return `${D.say(a, n)} → ${D.say(b, n)}${br}`;
    };
    function neden(h, denge) {
      if (!son) return `R_5'i ${say((R[1] * R[3]) / R[0])} kΩ yap ya da "Dengele"ye bas, sonra R_3 ile oyna.`;
      if (son.k === 'denge') return `Denge için R_5 = R_2·R_4 / R_1 = ${say(R[1])} · ${say(R[3])} / ${say(R[0])} ${es(R[4])} kΩ olmalı. Şimdi R_3'ü değiştir: hiçbir sayı oynamayacak.`;
      const o = son.once;
      if (son.k === 'hal') {
        if (denge) return `Hiçbir sayı oynamadı: a–d direnci hâlâ ${say(h.Rad)} kΩ, kaynak akımı ${say(h.I)} mA.`;
        return Math.abs(o.Rad - h.Rad) < 1e-9 ? '' : `Sayılar değişti (a–d direnci ${git(o.Rad, h.Rad, ' kΩ')}), demek ki R_3'ü silemez ya da tel sayamazsın.`;
      }
      if (R[son.k] === son.eski && son.k !== 2) return '';
      const art = R[son.k] > son.eski;
      const b = art ? 'büyüdü' : 'küçüldü';
      if (son.k === 2)
        return denge ? `R_3'ü ${say(R[2])} kΩ yaptın, hiçbir akım ve gerilim oynamadı. Denge şartında R_3 geçmez.` : Math.abs(o.i[2] - h.i[2]) < 1e-9 ? '' : `R_3 değişince köprü akımı da değişti: ${git(Math.abs(o.i[2]), Math.abs(h.i[2]), ' mA')}. Yönü ise değişmez, onu öbür dört direnç belirler.`;
      const sol = son.k === 0 || son.k === 3;
      const n = sol ? 'c' : 'b';
      const gor = son.k < 2 ? `a ile ${n} arasında` : `${n} ile d arasında`;
      const yuk = art === son.k > 2;
      return `R_${son.k + 1} ${b}: ${gor} daha ${art ? 'çok' : 'az'} gerilim düşüyor, bu yüzden ${n} **${yuk ? 'yükseldi' : 'alçaldı'}** (${git(sol ? o.Vc : o.Vb, sol ? h.Vc : h.Vb, ' V')}).`;
    }
    ciz();
  };
})();

/* Konu 6 arayüzleri: referansSec, kclKur, takimCoz, superdugum, denklemSay */
(function () {
  'use strict';
  const V = window.BZV;
  const D = V.D;
  const el = V.el;
  const { say, kart, kaydir, secim, dugme, canli } = D;
  const VS = (s) => D.html(s); // "V_1" → italik V, alt simge 1
  const par = (x, b) => (x < 0 ? `(${say(x, b)})` : say(x, b)); // eksi sayı parantezle
  const kesir = (p, q) => `<span class="k6-kes"><span>${p}</span><span>${q}</span></span>`;
  const obeb = (a, b) => (b ? obeb(b, a % b) : Math.abs(a));
  const okek = (a, b) => (a * b) / obeb(a, b);
  const topla = (l, b) => l.map((x) => par(x, b)).join(' + ');
  const boya = (p, k) => `<polyline class="k6-boya ${k}" points="${p.map((q) => q.join(',')).join(' ')}"/>`;
  const sahne = (c, cls) => {
    const s = el('div', 'viz-stage k1-sahne ' + (cls || ''));
    c.append(s);
    return s;
  };
  const satir = (c, ad) => {
    const r = el('div', 'viz-row k1-sat');
    if (ad) r.append(el('span', 'viz-lbl', ad));
    c.append(r);
    return r;
  };

  // ================================================================ devre modeli ve çizimi
  // Dal: u = uçlar. y0 = elemandan u[0]'a bakan yön. V'de + uç u[0]; I'da ok u[0]→u[1].
  const dal = (id, tip, u, x, y, y0, et, ek) => ({ id, tip, u: u.split(' '), x, y, y0, dik: y0 === 'yukari' || y0 === 'asagi', et, ...ek });
  const sinif = (o, k, id) => (o[k] && o[k][id]) || '';

  function eleman(d, cls) {
    if (d.aci != null) {
      // Eğik dallar (Video 6.4): işaretler dik kalsın diye kaynaklar elle çizilir
      if (d.tip === 'R') return `<g transform="rotate(${d.aci} ${d.x} ${d.y})">${D.direnc(d.x, d.y, { cls })}</g>`;
      const r = (d.aci * Math.PI) / 180;
      const [c, s] = [Math.cos(r), Math.sin(r)];
      const p = (k) => [d.x + c * k, d.y + s * k];
      if (d.tip === 'V') {
        const [a, b] = [p(9), p(-9)];
        return `<g class="dv-el ${cls}"><circle cx="${d.x}" cy="${d.y}" r="19"/><path class="dv-im" d="M${a[0] - 4.5},${a[1]} h9 M${a[0]},${a[1] - 4.5} v9 M${b[0] - 4.5},${b[1]} h9"/></g>`;
      }
      return `<g class="dv-el ${cls}"><path d="M${d.x},${d.y - 23} l23,23 l-23,23 l-23,-23 Z"/><path class="dv-im" d="M${p(11)} L${p(-5)}"/><path class="dv-imd" d="M-5,-5 L6,0 L-5,5 Z" transform="translate(${p(-6)}) rotate(${d.aci + 180})"/></g>`;
    }
    if (d.tip === 'R') return D.direnc(d.x, d.y, { dik: d.dik, cls });
    return D.kaynak(d.x, d.y, d.tip, d.tip.endsWith('V') ? d.y0 : D.ters(d.y0), { cls: 'dolu ' + cls });
  }
  function etiket(d, cls) {
    if (d.ep) return D.yazi(d.ep[0], d.ep[1], d.et, cls, d.ep[2]);
    const r = d.tip === 'R';
    if (d.dik) return d.yer === 'sol' ? D.yazi(d.x - (r ? 16 : 26), d.y, d.et, cls, 'end') : D.yazi(d.x + (r ? 16 : 26), d.y, d.et, cls, 'start');
    const m = r ? 21 : d.tip[0] === 'c' ? 33 : 30;
    return D.yazi(d.x, d.y + (d.yer === 'alt' ? m : -m), d.et, cls);
  }
  // Dalın n düğümüne yakın ucundaki akım oku. cikan: düğümden dışarı
  function ucOku(d, n, cikan, cls, uz) {
    const uc = d.u[0] === n ? d.y0 : D.ters(d.y0);
    const [a, b] = D.VEK[uc];
    return D.ok(d.x + a * (uz || 41), d.y + b * (uz || 41), cikan ? D.ters(uc) : uc, cls);
  }
  // o: {dal:{id:sınıf}, dug:{id:sınıf}, alt, ust, ad:{düğüm:yazı}, hedef}
  function ciz(v, o, aciklama) {
    o = o || {};
    let s = o.alt || '';
    Object.entries(v.dug).forEach(([k, g]) => {
      if (sinif(o, 'dug', k)) g.b.forEach((p) => (s += boya(p, sinif(o, 'dug', k))));
    });
    v.dal.forEach((d) => {
      const c = sinif(o, 'dal', d.id);
      if (/\bson\b/.test(c)) s += boya(d.dik ? [[d.x, d.y - 34], [d.x, d.y + 34]] : [[d.x - 34, d.y], [d.x + 34, d.y]], 'dalh ' + c);
    });
    v.tel.forEach((p) => (s += D.tel(p)));
    s += D.toprak(...v.toprak);
    Object.values(v.dug).forEach((g) => g.n && (s += D.dugum(...g.n)));
    v.dal.forEach((d) => {
      const c = sinif(o, 'dal', d.id);
      s += `<g class="k6-d ${c}">${eleman(d, '')}${etiket(d)}</g>`;
    });
    (v.not || []).forEach((n) => (s += n));
    Object.entries(v.dug).forEach(([k, g]) => {
      if (g.ad) s += D.yazi(g.ad[0], g.ad[1], (o.ad && o.ad[k]) || g.ad[2], (k === '0' ? 'dv-k' : 'dv-vur') + ' ' + sinif(o, 'yazi', k), g.ad[3]);
    });
    s += o.ust || '';
    if (o.hedef) {
      Object.entries(v.dug).forEach(([k, g]) => g.b.forEach((p) => (s += `<polyline class="k6-hdf" data-dug="${k}" points="${p.map((q) => q.join(',')).join(' ')}"/>`)));
      v.dal.forEach((d) => (s += `<rect class="k6-hdf el" data-dal="${d.id}" x="${d.x - 26}" y="${d.y - 26}" width="52" height="52"/>`));
    }
    return D.svg(v.W, v.H, s, aciklama || v.ad);
  }

  // ---------------------------------------------------------------- metindeki devreler
  const S62 = {
    ad: 'Soru 6.2', W: 420, H: 250, birim: ['Ω', 'A'], toprak: [250, 210],
    dal: [
      dal('I10', 'I', '0 2', 345, 155, 'asagi', '10 A', { d: 10 }),
      dal('I5', 'I', '2 1', 160, 44, 'sag', '5 A', { d: 5 }),
      dal('R2', 'R', '1 0', 70, 155, 'yukari', '2 Ω', { R: 2 }),
      dal('R6', 'R', '2 0', 250, 155, 'yukari', '6 Ω', { R: 6 }),
      dal('R4', 'R', '1 2', 160, 95, 'sol', '4 Ω', { R: 4, yer: 'alt' }),
    ],
    tel: [[[70, 95], [70, 210], [345, 210], [345, 95], [70, 95], [70, 44], [250, 44], [250, 210]]],
    dug: {
      1: { n: [70, 95], b: [[[70, 44], [70, 112]], [[70, 95], [112, 95]]], ad: [52, 84, '1'] },
      2: { n: [250, 95], b: [[[250, 44], [250, 112]], [[208, 95], [345, 95]]], ad: [266, 78, '2'] },
      0: { n: [250, 210], b: [[[70, 210], [345, 210]]], ad: [270, 230, 'referans, 0 V', 'start'] },
    },
    carp: { 2: 24 },
  };
  const S63 = {
    ad: 'Soru 6.3', W: 430, H: 220, birim: ['Ω', 'A'], toprak: [205, 180],
    dal: [
      dal('I14', 'I', '0 1', 45, 118, 'asagi', '14 A', { d: 14 }),
      dal('R4', 'R', '1 0', 135, 118, 'yukari', '4 Ω', { R: 4 }),
      dal('R5a', 'R', '1 2', 205, 50, 'sol', '5 Ω', { R: 5 }),
      dal('R5b', 'R', '2 0', 275, 118, 'yukari', '5 Ω', { R: 5 }),
      dal('I7', 'I', '2 0', 360, 118, 'yukari', '7 A', { d: 7 }),
    ],
    tel: [[[45, 50], [360, 50], [360, 180], [45, 180], [45, 50]], [[135, 50], [135, 180]], [[275, 50], [275, 180]]],
    dug: {
      1: { n: [135, 50], b: [[[45, 50], [158, 50]], [[135, 50], [135, 72]]], ad: [135, 28, '1'] },
      2: { n: [275, 50], b: [[[252, 50], [360, 50]], [[275, 50], [275, 72]]], ad: [275, 28, '2'] },
      0: { n: [205, 180], b: [[[45, 180], [360, 180]]], ad: [225, 200, 'referans, 0 V', 'start'] },
    },
  };
  const S66 = {
    ad: 'Soru 6.6', W: 440, H: 220, birim: ['kΩ', 'mA'], toprak: [215, 180],
    isim: { 1: 'V_s', 2: 'V_a', 3: 'V_b', 4: 'V_c' }, bilinen: { 1: 12 },
    dal: [
      dal('Vs', 'V', '1 0', 45, 118, 'yukari', '12 V', { d: 12 }),
      dal('R9a', 'R', '1 2', 100, 55, 'sol', '9 kΩ', { R: 9 }),
      dal('R6', 'R', '2 0', 155, 118, 'yukari', '6 kΩ', { R: 6 }),
      dal('R3a', 'R', '2 3', 215, 55, 'sol', '3 kΩ', { R: 3 }),
      dal('R4', 'R', '3 0', 275, 118, 'yukari', '4 kΩ', { R: 4 }),
      dal('R9b', 'R', '3 4', 330, 55, 'sol', '9 kΩ', { R: 9 }),
      dal('R3b', 'R', '4 0', 385, 118, 'yukari', '3 kΩ', { R: 3 }),
    ],
    tel: [[[45, 55], [385, 55], [385, 180], [45, 180], [45, 55]], [[155, 55], [155, 180]], [[275, 55], [275, 180]]],
    dug: {
      1: { n: [45, 55], b: [[[75, 55], [45, 55], [45, 75]]], ad: [42, 28, '1: V_s'] },
      2: { n: [155, 55], b: [[[126, 55], [188, 55]], [[155, 55], [155, 75]]], ad: [155, 28, '2: V_a'] },
      3: { n: [275, 55], b: [[[242, 55], [304, 55]], [[275, 55], [275, 75]]], ad: [275, 28, '3: V_b'] },
      4: { n: [385, 55], b: [[[356, 55], [385, 55], [385, 75]]], ad: [388, 28, '4: V_c'] },
      0: { n: [215, 180], b: [[[45, 180], [385, 180]]], ad: [235, 200, '5: referans, 0 V', 'start'] },
    },
  };
  const S67 = {
    ad: 'Soru 6.7', W: 430, H: 250, birim: ['Ω', 'A'], toprak: [205, 210],
    kontrol: { ad: 'i_x', p: '1', n: '2', R: 2 },
    dal: [
      dal('I3', 'I', '0 1', 50, 155, 'asagi', '3 A', { d: 3 }),
      dal('R2', 'R', '1 2', 128, 95, 'sol', '2 Ω', { R: 2, yer: 'alt' }),
      dal('R4b', 'R', '2 0', 205, 155, 'yukari', '4 Ω', { R: 4 }),
      dal('cI', 'cI', '3 0', 360, 155, 'yukari', '2i_x', { k: 1, ktr: ['1', '2'], kat: 2 }),
      dal('R4a', 'R', '1 3', 205, 40, 'sol', '4 Ω', { R: 4 }),
      dal('R8', 'R', '2 3', 282, 95, 'sol', '8 Ω', { R: 8, yer: 'alt' }),
    ],
    tel: [[[50, 95], [360, 95], [360, 210], [50, 210], [50, 40], [360, 40], [360, 95]], [[205, 95], [205, 210]]],
    not: [D.ok(87, 95, 'sag', 'soluk'), D.yazi(87, 76, 'i_x', 'dv-akim')],
    dug: {
      1: { n: [50, 95], b: [[[50, 40], [50, 116]], [[50, 95], [80, 95]]], ad: [32, 86, '1'] },
      2: { n: [205, 95], b: [[[172, 95], [238, 95]], [[205, 95], [205, 112]]], ad: [205, 74, '2'] },
      3: { n: [360, 95], b: [[[360, 40], [360, 116]], [[330, 95], [360, 95]]], ad: [378, 86, '3'] },
      0: { n: [205, 210], b: [[[50, 210], [360, 210]]], ad: [225, 230, 'referans, 0 V', 'start'] },
    },
  };
  const V62 = {
    ad: 'Video 6.2', W: 410, H: 250, toprak: [190, 210],
    dal: [
      dal('Vs', 'V', '1 0', 50, 155, 'yukari', '100 V', { d: 100 }),
      dal('R20', 'R', '1 x', 120, 95, 'sol', '20 Ω', { R: 20, yer: 'alt' }),
      dal('R50', 'R', 'x 0', 190, 155, 'yukari', '50 Ω', { R: 50 }),
      dal('R10', 'R', 'x y', 262, 95, 'sol', '10 Ω', { R: 10, yer: 'alt' }),
      dal('R100', 'R', '1 y', 190, 40, 'sol', '100 Ω', { R: 100 }),
      dal('R20b', 'R', 'y 0', 335, 155, 'yukari', '20 Ω', { R: 20 }),
    ],
    tel: [[[50, 95], [335, 95], [335, 210], [50, 210], [50, 40], [335, 40], [335, 95]], [[190, 95], [190, 210]]],
    dug: {
      1: { n: [50, 95], b: [[[50, 40], [50, 116]], [[50, 95], [88, 95]]], ad: [32, 86, '1'] },
      x: { n: [190, 95], b: [[[152, 95], [230, 95]], [[190, 95], [190, 112]]], ad: [190, 74, 'x'] },
      y: { n: [335, 95], b: [[[335, 40], [335, 112]], [[294, 95], [335, 95]]], ad: [353, 86, 'y'] },
      0: { n: [190, 210], b: [[[50, 210], [335, 210]]], ad: [210, 230, 'referans, 0 V', 'start'] },
    },
  };
  const S610 = {
    ad: 'Soru 6.10', W: 450, H: 285, toprak: [210, 244],
    dal: [
      dal('I2', 'I', '0 a', 35, 192, 'asagi', '2 A', { d: 2 }),
      dal('R2', 'R', 'a 0', 105, 192, 'yukari', '2 Ω', { R: 2 }),
      dal('Rx', 'R', 'a b', 210, 48, 'sol', '10 Ω', { R: 10, yer: 'alt' }),
      dal('Vs', 'V', 'b a', 210, 110, 'sag', '2 V', { d: 2, yer: 'alt' }),
      dal('R4', 'R', 'b 0', 315, 192, 'yukari', '4 Ω', { R: 4 }),
      dal('I7', 'I', 'b 0', 385, 192, 'yukari', '7 A', { d: 7 }),
    ],
    tel: [[[35, 110], [385, 110], [385, 244], [35, 244], [35, 110]], [[105, 244], [105, 48], [315, 48], [315, 244]]],
    dug: {
      a: { n: [105, 110], b: [[[35, 110], [178, 110]], [[105, 48], [105, 150]]], ad: [114, 91, 'a', 'start'] },
      b: { n: [315, 110], b: [[[242, 110], [385, 110]], [[315, 48], [315, 150]]], ad: [306, 91, 'b', 'end'] },
      0: { n: [210, 244], b: [[[35, 244], [385, 244]]], ad: [230, 264, 'referans, 0 V', 'start'] },
    },
    balon: [[72, 22, 276, 132]],
  };
  const S611 = {
    ad: 'Soru 6.11', W: 440, H: 235, toprak: [215, 195],
    dal: [
      dal('V14', 'V', 'a 0', 40, 138, 'yukari', '14 V', { d: 14 }),
      dal('R4', 'R', 'a b', 97, 70, 'sol', '4 Ω', { R: 4 }),
      dal('R3', 'R', 'b 0', 160, 138, 'yukari', '3 Ω', { R: 3 }),
      dal('V6', 'V', 'c b', 225, 70, 'sag', '6 V', { d: 6 }),
      dal('R2', 'R', 'c 0', 290, 138, 'yukari', '2 Ω', { R: 2 }),
      dal('R6', 'R', 'c 0', 375, 138, 'yukari', '6 Ω', { R: 6 }),
    ],
    tel: [[[40, 70], [375, 70], [375, 195], [40, 195], [40, 70]], [[160, 70], [160, 195]], [[290, 70], [290, 195]]],
    dug: {
      a: { n: [40, 70], b: [[[70, 70], [40, 70], [40, 98]]], ad: [36, 46, 'a'] },
      b: { n: [160, 70], b: [[[126, 70], [202, 70]], [[160, 70], [160, 92]]], ad: [160, 48, 'b'] },
      c: { n: [290, 70], b: [[[248, 70], [375, 70]], [[290, 70], [290, 92]]], ad: [290, 48, 'c'] },
      0: { n: [215, 195], b: [[[40, 195], [375, 195]]], ad: [235, 215, 'referans, 0 V', 'start'] },
    },
    balon: [[134, 24, 182, 78]],
  };
  const S612 = {
    ad: 'Soru 6.12', W: 440, H: 268, toprak: [215, 226],
    dal: [
      dal('R2', 'R', 'a 0', 45, 172, 'yukari', '2 Ω', { R: 2 }),
      dal('V20', 'V', 'a b', 105, 100, 'sol', '20 V', { d: 20 }),
      dal('I10', 'I', '0 b', 165, 172, 'asagi', '10 A', { d: 10 }),
      dal('R6', 'R', 'b c', 215, 100, 'sol', '6 Ω', { R: 6 }),
      dal('R4', 'R', 'c 0', 265, 172, 'yukari', '4 Ω', { R: 4 }),
      dal('cV', 'cV', 'c d', 325, 100, 'sol', '3V_x', { k: 3, ktr: ['a', 'd'] }),
      dal('R1', 'R', 'd 0', 385, 172, 'yukari', '1 Ω', { R: 1 }),
      dal('R3', 'R', 'a d', 215, 36, 'sol', '3 Ω', { R: 3, yer: 'alt' }),
    ],
    tel: [[[45, 100], [385, 100], [385, 226], [45, 226], [45, 36], [385, 36], [385, 100]], [[165, 100], [165, 226]], [[265, 100], [265, 226]]],
    not: [D.yazi(178, 14, '+', 'dv-pol'), D.yazi(215, 13, 'V_x'), D.yazi(252, 14, '−', 'dv-pol')],
    dug: {
      a: { n: [45, 100], b: [[[45, 36], [45, 122]], [[45, 100], [80, 100]]], ad: [29, 88, 'a'] },
      b: { n: [165, 100], b: [[[130, 100], [188, 100]], [[165, 100], [165, 122]]], ad: [165, 80, 'b'] },
      c: { n: [265, 100], b: [[[242, 100], [298, 100]], [[265, 100], [265, 122]]], ad: [265, 80, 'c'] },
      d: { n: [385, 100], b: [[[385, 36], [385, 122]], [[352, 100], [385, 100]]], ad: [401, 88, 'd'] },
      0: { n: [215, 226], b: [[[45, 226], [385, 226]]], ad: [235, 246, 'referans, 0 V', 'start'] },
    },
    balon: [[12, 54, 176, 82], [243, 54, 176, 82]],
  };
  const S613 = {
    ad: 'Soru 6.13', W: 440, H: 275, toprak: [220, 234],
    dal: [
      dal('V25', 'V', 'A B', 138, 105, 'sol', '25 V', { d: 25 }),
      dal('cV', 'cV', 'C B', 302, 105, 'sag', '5i', { k: 2.5, ktr: ['A', '0'] }),
      dal('R2', 'R', 'A 0', 55, 182, 'yukari', '2 Ω', { R: 2 }),
      dal('R4', 'R', 'B 0', 220, 182, 'yukari', '4 Ω', { R: 4 }),
      dal('R3', 'R', 'C 0', 385, 182, 'yukari', '3 Ω', { R: 3 }),
      dal('R6', 'R', 'A C', 220, 42, 'sol', '6 kΩ', { R: 6000, yer: 'alt' }),
    ],
    tel: [[[55, 105], [385, 105], [385, 234], [55, 234], [55, 42], [385, 42], [385, 105]], [[220, 105], [220, 234]]],
    not: [D.ok(55, 146, 'asagi', 'soluk'), `<text class="dv-y dv-akim" x="68" y="146" dominant-baseline="central" font-style="italic">i</text>`],
    dug: {
      A: { n: [55, 105], b: [[[55, 42], [55, 126]], [[55, 105], [108, 105]]], ad: [38, 92, 'A'] },
      B: { n: [220, 105], b: [[[168, 105], [270, 105]], [[220, 105], [220, 126]]], ad: [220, 86, 'B'] },
      C: { n: [385, 105], b: [[[385, 42], [385, 126]], [[334, 105], [385, 105]]], ad: [402, 92, 'C'] },
      0: { n: [220, 234], b: [[[55, 234], [385, 234]]], ad: [240, 254, 'referans, 0 V', 'start'] },
    },
    balon: [[20, 20, 400, 112]],
  };
  const EG = 45;
  const V64 = {
    ad: 'Video 6.4', W: 400, H: 330, toprak: [226, 165],
    dal: [
      dal('V5', 'V', '1 4', 130, 95, 'sag', '5 V', { d: 5, aci: -EG, ep: [94, 58, 'end'] }),
      dal('cI', 'cI', '1 2', 270, 95, 'sol', '3V_x', { k: 3, ktr: ['4', '3'], aci: EG + 180, ep: [294, 72, 'start'] }),
      dal('R5', 'R', '1 0', 200, 92, 'yukari', '5 Ω', { R: 5, ep: [217, 92, 'start'] }),
      dal('I2', 'I', '0 4', 128, 165, 'sag', '2 A', { d: 2, yer: 'alt' }),
      dal('R2', 'R', '2 0', 280, 165, 'sag', '2 Ω', { R: 2, yer: 'alt' }),
      dal('R3', 'R', '0 3', 200, 236, 'yukari', '3 Ω', { R: 3 }),
      dal('R4', 'R', '4 3', 130, 235, 'sol', '4 Ω', { R: 4, aci: EG, ep: [146, 217, 'start'] }),
      dal('R1', 'R', '2 3', 270, 235, 'sag', '1 Ω', { R: 1, aci: -EG, ep: [288, 252, 'start'] }),
    ],
    tel: [[[200, 25], [60, 165], [200, 305], [340, 165], [200, 25], [200, 305]], [[60, 165], [340, 165]]],
    not: [D.yazi(70, 199, '+', 'dv-pol'), D.yazi(103, 254, 'V_x', '', 'end'), D.yazi(158, 290, '−', 'dv-pol')],
    dug: {
      1: { n: [200, 25], b: [[[176, 49], [200, 25], [224, 49]], [[200, 25], [200, 55]]], ad: [242, 26, '1'] },
      2: { n: [340, 165], b: [[[316, 141], [340, 165], [316, 189]], [[340, 165], [312, 165]]], ad: [358, 165, '2'] },
      3: { n: [200, 305], b: [[[176, 281], [200, 305], [224, 281]], [[200, 305], [200, 275]]], ad: [222, 316, '3'] },
      4: { n: [60, 165], b: [[[84, 141], [60, 165], [84, 189]], [[60, 165], [94, 165]]], ad: [17, 165, '4'] },
      0: { n: [200, 165], b: [[[164, 165], [244, 165]], [[200, 130], [200, 200]]], ad: [226, 196, '0 V', 'middle'] },
    },
    balon: [{ cx: 130, cy: 95, rx: 132, ry: 42, aci: -EG }],
  };
  const balon = (b, k, cls) =>
    Array.isArray(b)
      ? `<rect class="k6-balon b${k} ${cls || ''}" x="${b[0]}" y="${b[1]}" width="${b[2]}" height="${b[3]}" rx="16"/>`
      : `<ellipse class="k6-balon b${k} ${cls || ''}" cx="${b.cx}" cy="${b.cy}" rx="${b.rx}" ry="${b.ry}" transform="rotate(${b.aci} ${b.cx} ${b.cy})"/>`;

  // ================================================================ 1) referansı taşı
  V.reg.referansSec = function (host) {
    const c = kart(host, 'Referans düğümünü taşı', 'k6');
    const R = { ab: 2, bc: 4 };
    const Vs = 12;
    const I = Vs / (R.ab + R.bc);
    const h = { a: Vs, b: I * R.bc, c: 0 }; // en alttaki tele göre yükseklik
    const PX = 12; // 1 V kaç piksel
    const Y = (v) => 200 - v * PX;
    let ref = 'c';
    const r = satir(c, 'Referans düğümü');
    const sec = secim(r, 'Referans düğümü', [['a', 'a'], ['b', 'b'], ['c', 'c (alt tel)']], 'c', git);
    const g = el('div', 'k6-ref');
    const s1 = sahne(g);
    const s2 = sahne(g);
    c.append(g);
    const kut = el('div', 'k6-kutular');
    const ac = canli();
    c.append(kut, ac);
    // Merdiven bir kez çizilir: basamaklar yerinde durur, cetvel kayar
    const cent = [];
    for (let v = -12; v <= 12; v += 4) cent.push(`<path class="k6-cent ${v ? '' : 'sifir'}" d="M52,${-v * PX} H${v ? 60 : 300}"/>` + D.yazi(46, -v * PX, say(v), 'dv-k ' + (v ? '' : 'sifir'), 'end'));
    const bas = (k, x) => `<path class="k6-bas" data-b="${k}" d="M${x},${Y(h[k])} h72"/>` + `<text class="dv-y dv-vur" data-t="${k}" x="${x + 36}" y="${Y(h[k]) - 12}" text-anchor="middle" dominant-baseline="central"></text>`;
    const olcu = (x, u, a) => `<path class="k6-olcu" d="M${x},${Y(h[u]) + 3} V${Y(h[a]) - 3} M${x - 4},${Y(h[u]) + 9} l4,-6 l4,6 M${x - 4},${Y(h[a]) - 9} l4,6 l4,-6"/>` + D.yazi(x + 8, (Y(h[u]) + Y(h[a])) / 2, say(h[u] - h[a]) + ' V', 'dv-akim', 'start');
    s2.innerHTML = D.svg(
      310, 250,
      `<defs><clipPath id="k6-kirp"><rect x="0" y="40" width="310" height="176"/></clipPath></defs>` + D.yazi(6, 14, 'okunan gerilim (V)', 'dv-k', 'start') +
        `<path class="k6-cent" d="M56,42 V214"/><g clip-path="url(#k6-kirp)"><g class="k6-cetvel">${cent.join('')}</g></g>` +
        `<path class="dv-bag" d="M142,${Y(h.b)} H70"/><path class="dv-bag" d="M222,${Y(h.b)} H178"/>` +
        olcu(106, 'a', 'b') + olcu(186, 'b', 'c') + bas('a', 70) + bas('b', 150) + bas('c', 228) +
        D.yazi(180, 236, 'Basamaklar yerinde, 0 çizgisi taşınır', 'dv-k'),
      'Düğüm gerilimleri basamak olarak; sıfır çizgisi seçilen referansta'
    );
    s1.addEventListener('click', (e) => {
      const t = e.target.closest('[data-dug]');
      if (t) git(t.dataset.dug);
    });
    function git(k) {
      const once = ref;
      ref = k;
      sec(k);
      yaz(once);
    }
    function yaz(once) {
      const v = { a: h.a - h[ref], b: h.b - h[ref], c: h.c - h[ref] };
      const ny = { a: [56, 34], b: [240, 34], c: [92, 222] };
      let o = '';
      const bol = { a: [[56, 96], [56, 60], [122, 60]], b: [[172, 60], [240, 60], [240, 96]], c: [[56, 160], [56, 200], [240, 200], [240, 160]] };
      o += boya(bol[ref], 'ref') + D.tel([[56, 60], [240, 60], [240, 200], [56, 200], [56, 60]]);
      o += D.kaynak(56, 130, 'V', 'yukari', { cls: 'dolu' }) + D.yazi(82, 130, '12 V', '', 'start') + D.direnc(148, 60, {}) + D.yazi(148, 84, say(R.ab) + ' kΩ') + D.direnc(240, 130, { dik: true }) + D.yazi(224, 130, say(R.bc) + ' kΩ', '', 'end');
      o += D.ok(100, 60, 'sag') + D.yazi(100, 35, `I = ${say(I)} mA`, 'dv-akim', 'start');
      o += { a: D.tel([[56, 60], [22, 60]]) + D.toprak(22, 60), b: D.tel([[240, 60], [276, 60]]) + D.toprak(276, 60), c: D.toprak(148, 200) }[ref];
      Object.keys(ny).forEach((n) => (o += D.dugum(...{ a: [56, 60], b: [240, 60], c: [148, 200] }[n]) + D.yazi(...ny[n], `${n}: ${say(v[n])} V`, n === ref ? 'k6-sifir' : 'dv-vur')));
      Object.keys(bol).forEach((n) => (o += `<polyline class="k6-hdf" data-dug="${n}" points="${bol[n].map((q) => q.join(',')).join(' ')}"/>`));
      s1.innerHTML = D.svg(300, 250, o, `Referans ${ref}: Va ${say(v.a)}, Vb ${say(v.b)}, Vc ${say(v.c)} volt`);
      s2.querySelector('.k6-cetvel').style.transform = `translateY(${Y(h[ref])}px)`;
      s2.querySelectorAll('[data-t]').forEach((t) => (t.textContent = `${t.dataset.t}: ${say(v[t.dataset.t])} V`));
      s2.querySelectorAll('[data-b]').forEach((t) => t.classList.toggle('ref', t.dataset.b === ref));
      kut.innerHTML = [['V_a', v.a], ['V_b', v.b], ['V_c', v.c]].map(([a, x]) => `<div class="${x ? '' : 'sifir'}"><span>${VS(a)}</span><b>${say(x)} V</b></div>`).join('') +
        `<div class="sabit"><span>${VS('V_a')} − ${VS('V_b')}</span><b>${say(v.a - v.b)} V</b></div><div class="sabit"><span>${VS('V_b')} − ${VS('V_c')}</span><b>${say(v.b - v.c)} V</b></div>`;
      const kay = once ? h[once] - h[ref] : 0;
      ac.innerHTML =
        `<p>${{
          c: 'Alt tel referans. Kaynağın − ucu 0 V, a hemen 12 V okunur.',
          b: `Sıfır noktası b'de. Alt tele göre hepsi ${say(h.b)} V aşağı kaydı. c artık referansın altında, bu yüzden <b>eksi</b>.`,
          a: `Sıfır noktası a'da. Alt tele göre hepsi ${say(h.a)} V aşağı kaydı. Kaynağın + ucu toprakta, öbür ucu <b>${say(v.c)} V</b>.`,
        }[ref]}${kay ? ` <span class="k1-kck">(Son adımda üç gerilim de ${say(Math.abs(kay))} V ${kay > 0 ? 'arttı' : 'azaldı'}.)</span>` : ''}</p>` +
        `<p class="k6-hes"><i class="dv-i">I</i> = ${kesir(`${VS('V_a')} − ${VS('V_b')}`, say(R.ab) + ' kΩ')} = ${kesir(`${say(v.a)} − ${par(v.b)}`, say(R.ab))} = ${kesir(say(v.a - v.b), say(R.ab))} = <b>${say((v.a - v.b) / R.ab)} mA</b></p>` +
        '<p class="k1-not">Fark aynı, akım aynı. Akımı tek tek gerilimler değil, aralarındaki fark belirler.</p>';
    }
    yaz();
  };

  // ================================================================ 2) KCL'yi terim terim kur
  const adi = (v, n) => (v.isim && v.isim[n]) || 'V_' + n; // düğüm geriliminin adı
  const uclar = (d) => d.u.map((k) => (k === '0' ? 'ref' : k)).join('–');
  // Doğrusal ifade: [[katsayı, ad], ...] → "3V₁ − V₂"
  function dogrusal(l) {
    const o = l.filter(([k]) => Math.abs(k) > 1e-9);
    return o.map(([k, a], i) => `${k < 0 ? (i ? ' − ' : '−') : i ? ' + ' : ''}${Math.abs(k) === 1 ? '' : say(Math.abs(k), 4)}${VS(a)}`).join('') || '0';
  }
  // Seçili düğümdeki KCL'nin sade hâli: Σ kat[j]·V_j = sag (paydalardan kurtulmuş)
  function sadeKcl(v, n) {
    const b = v.bilinen || {};
    const bagli = v.dal.filter((d) => d.u.includes(n));
    const m = (v.carp && v.carp[n]) || bagli.filter((d) => d.tip === 'R').reduce((a, d) => okek(a, d.R), 1);
    const kat = {};
    let sag = 0;
    const ekle = (k, x) => {
      if (k === '0') return;
      if (k in b) sag -= x * b[k];
      else kat[k] = (kat[k] || 0) + x;
    };
    bagli.forEach((d) => {
      const cik = d.u[0] === n ? 1 : -1;
      if (d.tip === 'R') {
        ekle(n, m / d.R);
        ekle(d.u[0] === n ? d.u[1] : d.u[0], -m / d.R);
      } else if (d.tip === 'I') sag -= cik * m * d.d;
      else {
        ekle(d.ktr[0], cik * m * d.k);
        ekle(d.ktr[1], -cik * m * d.k);
      }
    });
    const i = sag < 0 ? -1 : 1;
    return { m, sag: +(i * sag).toFixed(6) + 0, kat: Object.keys(v.dug).filter((k) => kat[k]).map((k) => [+(i * kat[k]).toFixed(6), adi(v, k)]) };
  }
  V.reg.kclKur = function (host) {
    const DV = { 62: S62, 63: S63, 66: S66, 67: S67 };
    const c = kart(host, 'KCL denklemini terim terim kur', 'k6');
    let v = S62;
    let coz = D.dugumCoz(v.dal);
    let n = '1';
    let yaz = 'A';
    let ekli = [];
    let ters = new Set();
    let cevir = new Set();
    let son = null;
    let eksik = false;
    let uyari = '';
    const r0 = satir(c, 'Devre');
    secim(r0, 'Devre', Object.entries(DV).map(([k, x]) => [k, x.ad]), '62', (k) => {
      v = DV[k];
      coz = D.dugumCoz(v.dal);
      dugKur();
      dugSec(Object.keys(v.dug).find((x) => x !== '0' && !(v.bilinen && x in v.bilinen)));
    });
    const s = sahne(c, 'k6-buyuk');
    const r1 = satir(c, 'Düğüm');
    const dugK = el('span');
    r1.append(dugK);
    const rY = satir(c, 'Yazım');
    secim(rY, 'Denklemin yazımı', [['A', 'giren = çıkan'], ['B', 'çıkanların toplamı = 0']], 'A', (k) => {
      yaz = k;
      uyari = '';
      goster();
    });
    const r2 = satir(c, 'Dallar');
    const dalK = el('div', 'k6-dallar');
    r2.append(dalK);
    const denk = el('div', 'k6-denk');
    const ac = canli();
    ac.classList.add('k6-neden');
    const bit = el('div', 'k6-bit');
    c.append(denk, ac, bit);
    const r3 = satir(c);
    const bSira = dugme(r3, 'Sıradaki dal', sirada, 'primary');
    const bBit = dugme(r3, 'Denklem tamam mı?', () => {
      eksik = true;
      uyari = '';
      goster();
    });
    const bOk = dugme(r3, 'Bu direncin okunu çevir', () => {
      ters.has(son) ? ters.delete(son) : ters.add(son);
      uyari = '';
      goster();
    });
    dugme(r3, 'Düğümü sıfırla', () => dugSec(n));
    let dugIsaret;
    function dugKur() {
      dugK.innerHTML = '';
      dugIsaret = secim(dugK, 'KCL yazılacak düğüm', Object.keys(v.dug).filter((k) => k !== '0').map((k) => [k, k]).concat([['0', 'referans']]), n, dugSec);
    }
    function dugSec(k) {
      n = k;
      ekli = [];
      ters = new Set();
      cevir = new Set();
      son = null;
      eksik = false;
      uyari = '';
      dugIsaret(k);
      goster();
    }
    s.addEventListener('click', (e) => {
      const a = e.target.closest('[data-dal]');
      const b = e.target.closest('[data-dug]');
      if (a) dokun(a.dataset.dal);
      else if (b) dugSec(b.dataset.dug);
    });
    const bul = (id) => v.dal.find((d) => d.id === id);
    const bagli = () => v.dal.filter((d) => d.u.includes(n));
    const engel = () => n === '0' || (v.bilinen && n in v.bilinen);
    const bekleyen = () => ekli.find((id) => bul(id).tip === 'cI' && !cevir.has(id));
    const tamam = () => !engel() && ekli.length === bagli().length && !bekleyen();
    function dokun(id) {
      const d = bul(id);
      uyari = '';
      eksik = false;
      if (engel()) uyari = '';
      else if (!d.u.includes(n)) uyari = `<b>${d.et}</b> dalı ${d.u.map((k) => (k === '0' ? 'referans' : 'düğüm ' + k)).join(' ile ')} arasında. Seçtiğin düğüme değmiyor, bu KCL'ye <b>girmez</b>.`;
      else {
        if (d.tip === 'cI' && ekli.includes(id)) cevir.add(id);
        if (!ekli.includes(id)) ekli.push(id);
        son = id;
      }
      goster();
    }
    function sirada() {
      const b = bekleyen();
      if (b) return dokun(b);
      const d = bagli().find((x) => !ekli.includes(x.id));
      if (d) dokun(d.id);
    }
    // Düğümün geriliminin terimdeki yazılışı
    const ger = (k) => (k === '0' ? '0' : v.bilinen && k in v.bilinen ? say(v.bilinen[k]) : VS(adi(v, k)));
    const cikar = (a, b) => (b === '0' ? ger(a) : `${ger(a)} − ${ger(b)}`);
    const cikan = (d) => (d.tip === 'R' ? !ters.has(d.id) : d.u[0] === n);
    const obur = (d) => (d.u[0] === n ? d.u[1] : d.u[0]);
    const deger = (d) => coz.I[d.id] * (d.u[0] === n ? 1 : -1) * (cikan(d) ? 1 : -1); // seçilen ok yönünde akım
    function terim(d, m) {
      if (d.tip === 'I') return say(d.d * (m || 1));
      if (d.tip === 'cI') {
        const f = cikar(...d.ktr);
        return !m ? (cevir.has(d.id) ? `(${f})` : VS(d.et)) : (m * d.k === 1 ? '' : say(m * d.k)) + `(${f})`;
      }
      const o = obur(d);
      const [a, b] = ters.has(d.id) ? [o, n] : [n, o];
      if (!m) return kesir(cikar(a, b), d.R);
      const k = m / d.R;
      return (k === 1 ? '' : say(k)) + (b === '0' ? ger(a) : `(${cikar(a, b)})`);
    }
    // liste → denklem. m verilirse paydasız hâli
    function denklem(l, m, bos) {
      const t = (d) => (m ? terim(d, m) : `<span class="k6-ter ${cikan(d) ? 'cik' : 'gir'} ${d.id === son ? 'son' : ''}">${terim(d)}</span>`);
      const nk = bos ? '<span class="k6-bos">…</span>' : '';
      if (yaz === 'A') {
        const yan = (x) => l.filter((d) => cikan(d) === x).map(t).join(' + ') + (nk && l.some((d) => cikan(d) === x) ? ' + ' + nk : nk);
        return `<span class="k6-yan">${yan(false) || '0'}</span><span class="k6-es">=</span><span class="k6-yan">${yan(true) || '0'}</span>`;
      }
      const g = l.map((d, i) => (cikan(d) ? (i ? ' + ' : '') : i ? ' − ' : '−') + t(d)).join('') + (nk ? (l.length ? ' + ' : '') + nk : '');
      return `<span class="k6-yan">${g}</span><span class="k6-es">=</span><span class="k6-yan">0</span>`;
    }
    function neden(d) {
      const g = cikan(d);
      const o = obur(d);
      if (d.tip === 'I')
        return `<b>${d.et}</b>: akım kaynağının oku düğüme ${g ? '<b>dışarı</b> bakıyor, akım çıkıyor' : '<b>giriyor</b>'}. Değeri olduğu gibi yazılır, Ohm kanunu gerekmez. ` +
          (yaz === 'A' ? `${g ? 'Çıkan (sağ)' : 'Giren (sol)'} tarafa ${say(d.d)}.` : g ? `Çıkan akım artı: +${say(d.d)}.` : `Giren akım eksi işaretle: −${say(d.d)}.`);
      if (d.tip === 'cI') {
        const k = v.kontrol;
        const f = `${VS(adi(v, k.p))} − ${VS(adi(v, k.n))}`;
        return !cevir.has(d.id)
          ? `<b>${VS(d.et)}</b>: bağımlı akım kaynağı, oku düğümden çıkıyor. Şimdilik ifadesiyle yazdık. Ama ${VS(k.ad)} yeni bir bilinmeyen. <b>Sıradaki adım: kontrolü çevir.</b>`
          : `Kontrolü çevirdik: ${VS(k.ad)}, ${k.p} numaradan ${k.n} numaraya ${k.R} Ω üzerinden akıyor. ${VS(k.ad)} = ${kesir(f, k.R)}, öyleyse ${VS(d.et)} = ${d.kat} · ${kesir(f, k.R)} = ${f}. Artık yalnız düğüm gerilimleri var.`;
      }
      const uc = o === '0' ? ' Öbür uç referans (0 V), <b>−0 yazılmaz</b>.' : v.bilinen && o in v.bilinen ? ` Öbür uç düğüm ${o}, gerilimi hazır: ${say(v.bilinen[o])} V.` : '';
      if (g) return `<b>${d.et}</b>: ok bu düğümden <b>çıkıyor</b>. Kendi gerilimim eksi öbür uç, bölü R: ${terim(d)}.${uc}`;
      return `<b>${d.et}</b>: oku çevirdin, akım düğüme <b>giriyor</b>. Terim de çevrildi: önce okun çıktığı uç (${ger(o)}), sonra bu düğüm. ` +
        (yaz === 'A' ? 'Terim karşı tarafa geçti ve işareti değişti. Denklem aynı denklem.' : `Giren akım eksi yazılır: −${terim(d)}, bu da ${kesir(cikar(n, o), d.R)} ile aynıdır.`);
    }
    function goster() {
      const bg = bagli();
      const t = tamam();
      const cls = {};
      ekli.forEach((id) => (cls[id] = (cikan(bul(id)) ? 'cik' : 'gir') + (id === son ? ' son' : '')));
      if (eksik && !engel()) bg.filter((d) => !ekli.includes(d.id)).forEach((d) => (cls[d.id] = 'eksik son'));
      s.innerHTML = ciz(v, {
        dal: cls,
        dug: { [n]: 'sec' },
        ust: ekli.map((id) => ucOku(bul(id), n, cikan(bul(id)), cikan(bul(id)) ? 'k6-ocik' : 'k6-ogir')).join(''),
        hedef: true,
      }, `${v.ad}, seçili düğüm ${n === '0' ? 'referans' : n}, yazılan terim ${ekli.length}`);
      const od = document.activeElement && dalK.contains(document.activeElement) ? document.activeElement.dataset.id : null;
      dalK.innerHTML = '';
      v.dal.forEach((d) => {
        const b = dugme(dalK, '', () => dokun(d.id), 'k6-dal ' + (cls[d.id] || ''));
        b.innerHTML = `${VS(d.et)} <small>${uclar(d)}</small>`;
        b.dataset.id = d.id;
        b.setAttribute('aria-pressed', ekli.includes(d.id));
        if (d.id === od) b.focus({ preventScroll: true });
      });
      bSira.disabled = engel() || t;
      bSira.textContent = bekleyen() ? 'Kontrolü çevir' : 'Sıradaki dal';
      bBit.disabled = engel();
      bOk.disabled = !son || bul(son).tip !== 'R';
      bit.innerHTML = '';
      if (n === '0') {
        denk.innerHTML = `<small>Referans</small><div><span>${VS('V_ref')} = 0</span></div>`;
        ac.innerHTML = '<p>Referansın gerilimi 0. Buradaki KCL öbürlerinin toplamıdır, <b>yeni bilgi vermez</b>. Başka bir düğüm seç.</p>';
        return;
      }
      if (engel()) {
        denk.innerHTML = `<small>Düğüm ${n}: kısıt denklemi</small><div><span>${VS(adi(v, n))} = ${say(v.bilinen[n])} V</span></div>`;
        ac.innerHTML = `<p>Bu düğüm kaynağa bağlı, ${VS(adi(v, n))} = ${say(v.bilinen[n])} V <b>hazır</b>. Kaynağın akımını bilmiyoruz, burada <b>KCL yazma</b>. Düğüm 2, 3 ve 4'te yaz.</p>`;
        return;
      }
      const l = ekli.map(bul);
      denk.innerHTML = `<small>Düğüm ${n} · ${bg.length} daldan ${ekli.length} tanesi yazıldı</small><div>${denklem(l, 0, ekli.length < bg.length)}</div>`;
      let a = uyari || (son ? neden(bul(son)) : `Düğüm ${n} seçili. Boyalı telin tamamı aynı düğümdür. Bu düğüme değen dallara dokun: şekilden ya da düğmelerden.`);
      if (eksik) {
        const k = bg.length - ekli.length;
        a = k
          ? `Bu düğüme <b>${bg.length} dal</b> bağlı, <b>${ekli.length} terim</b> yazdın. Kırmızı ${k > 1 ? 'dallar' : 'dal'} eksik. Her dal için tam bir terim gerekir.`
          : bekleyen() ? `Terim sayısı tamam, ama denklemde hâlâ ${VS(v.kontrol.ad)} var. Onu da düğüm gerilimleriyle yaz.` : `Tamam: ${bg.length} dal, ${ekli.length} terim. Hiçbir dal unutulmadı.`;
      }
      ac.innerHTML = `<p>${a}</p>`;
      if (!t) return;
      const q = sadeKcl(v, n);
      const [bR, bI] = v.birim;
      const ds = l.map(deger);
      const eksi = l.filter((d, i) => d.tip === 'R' && ds[i] < -1e-9);
      const bs = bI === 'mA' ? 3 : 2;
      const saglama = yaz === 'A'
        ? `${topla(l.filter((d) => !cikan(d)).map(deger), bs) || '0'} = ${topla(l.filter(cikan).map(deger), bs) || '0'}`
        : `${topla(l.map((d) => (cikan(d) ? 1 : -1) * deger(d)), bs)} = 0`;
      const kisa = !q.sag && q.kat.length === 2 && q.kat.some(([k]) => k === -1);
      bit.innerHTML =
        `<p><b>Sadeleştir.</b> Her terimi ${q.m} ile çarp, paydalar gider${bR === 'kΩ' ? ' (V, kΩ, mA)' : ''}:</p><div class="k6-denk sade"><div>${denklem(l, q.m)}</div><div class="k6-sonuc"><span>${dogrusal(q.kat)} = ${say(q.sag)}</span></div></div>` +
        (kisa ? `<p>Yani ${dogrusal([[1, q.kat.find(([k]) => k === -1)[1]]])} = ${dogrusal(q.kat.filter(([k]) => k !== -1))}.</p>` : '') +
        `<p>Öbür düğümlerin denklemleriyle birlikte çözülünce: ${Object.keys(v.dug).filter((k) => k !== '0' && !(v.bilinen && k in v.bilinen)).map((k) => `${VS(adi(v, k))} = <b>${say(coz.V[k], bs)} V</b>`).join(', ')}.</p>` +
        `<p>Yerine koy (${bI}): <span class="k1-h">${saglama}</span>. Tuttu.</p>` +
        (eksi.length ? `<p class="k1-not">${eksi.map((d) => `${d.et} (${uclar(d)})`).join(' ve ')} akımı <b>eksi</b> çıktı: gerçek akım çizdiğin okun tersine akıyor. Denklem yine de doğru, oku baştan doğru tahmin etmen gerekmez.</p>` : '');
    }
    dugKur();
    dugSec('1');
  };

  // ================================================================ 3) 2×2 takım çözücü
  V.reg.takimCoz = function (host) {
    const HZ = {
      s62: ['Soru 6.2', [3, -1, 20, -6, 10, 120], ['V_1', 'V_2']],
      s63: ['Soru 6.3', [9, -4, 280, 1, -2, 35], ['V_1', 'V_2']],
      v62: ['Video 6.2', [17, -10, 500, 5, -8, -50], ['U_x', 'U_y']],
      v63: ['Video 6.3', [12, -5, 50, 5, -7, -10], ['V_B', 'V_C']],
      tekrar: ['Aynı KCL iki kez', [3, -1, 20, -6, 2, -40], ['V_1', 'V_2']],
      celiski: ['Çelişen denklemler', [3, -1, 20, -6, 2, 10], ['V_1', 'V_2']],
    };
    let k = [...HZ.s62[1]];
    let ad = HZ.s62[2];
    let yol = 'yok';
    const P = new V.Player(host, { stageClass: 'k6-takim', render: (f, sure) => V.flip(P.stage, f.h, sure) });
    P.card.classList.add('k1', 'k6');
    P.card.setAttribute('role', 'group');
    P.card.setAttribute('aria-label', 'İki bilinmeyenli takımı adım adım çöz');
    P.msg.setAttribute('aria-live', 'polite');
    const hiz = P.card.querySelector('.viz-rng input'); // okumaya zaman kalsın
    hiz.value = 0;
    hiz.oninput();
    const ust = el('div', 'k6-ust');
    P.card.prepend(ust);
    const r1 = satir(ust, 'Yol');
    secim(r1, 'Çözüm yolu', [['yok', 'Yok etme'], ['cramer', 'Cramer'], ['ters', 'Ters matris']], 'yok', (x) => {
      yol = x;
      kur();
    });
    const r2 = satir(ust, 'Takım');
    Object.values(HZ).forEach(([t, d, a]) =>
      dugme(r2, t, () => {
        k = [...d];
        ad = a;
        giris();
        kur();
      })
    );
    const gr = el('div', 'k6-giris');
    const hata = el('p', 'k6-hata');
    hata.setAttribute('role', 'alert');
    ust.append(gr, hata);
    const oku = (t) => {
      const s = t.trim().replace(/−/g, '-').replace(',', '.');
      return /^-?\d+(\.\d+)?$/.test(s) ? +s : NaN;
    };
    const kutu = [0, 1, 2, 3, 4, 5].map((i) => {
      const x = el('input', 'viz-in');
      x.type = 'text';
      x.inputMode = 'text';
      x.oninput = () => {
        const v = kutu.map((q) => oku(q.value));
        kutu.forEach((q, j) => q.setAttribute('aria-invalid', isNaN(v[j]) || Math.abs(v[j]) > 9999));
        if (v.some((q) => isNaN(q) || Math.abs(q) > 9999)) return (hata.textContent = 'Her kutuya bir sayı yaz (en çok 9999). Örnek: −2,5');
        hata.textContent = '';
        k = v;
        kur();
      };
      return x;
    });
    function giris() {
      gr.innerHTML = '';
      hata.textContent = '';
      [0, 1].forEach((s) => {
        const r = el('div');
        [VS(ad[0]) + ' +', VS(ad[1]) + ' =', ''].forEach((t, j) => {
          const x = kutu[3 * s + j];
          x.value = say(k[3 * s + j], 4);
          x.removeAttribute('aria-invalid');
          x.setAttribute('aria-label', `${s + 1}. denklem, ${j < 2 ? ad[j].replace('_', '') + ' katsayısı' : 'sağ taraf'}`);
          r.append(x, el('span', '', t));
        });
        gr.append(r);
      });
    }
    const t = (x) => +x.toFixed(6) + 0;
    const S = (x) => say(x, 3);
    const Pz = (x) => par(x, 3);
    // n/d: sadeleşen küçük kesir varsa onu da göster
    function bol(n, d) {
      const v = n / d;
      let o = kesir(S(n), S(d));
      const g = Number.isInteger(n) && Number.isInteger(d) ? obeb(n, d) : 1;
      const [p, q] = [(n / g) * Math.sign(d), Math.abs(d) / g];
      if (Number.isInteger(t(v))) return `${o} = <b>${S(v)}</b>`;
      if (Number.isInteger(n) && Number.isInteger(d) && q <= 12 && q !== Math.abs(d)) o += ` = ${kesir(say(p), q)}`;
      return `${o} ${t(v * 100) === Math.round(t(v * 100)) ? '=' : '≈'} <b>${say(v)}</b>`;
    }
    // Denklem satırı. o: {ek: soldaki ad, not, c:[sınıflar], key}
    function sat(e, o) {
      const c = (o && o.c) || [];
      const h = (x, i) => {
        const s = !x ? '' : (i && e[0] ? (x < 0 ? '− ' : '+ ') : x < 0 ? '−' : '') + (Math.abs(x) === 1 ? '' : S(Math.abs(x))) + VS(ad[i]);
        return `<span class="${c[i] || ''}">${s || (i ? (e[0] ? '' : '0') : '')}</span>`;
      };
      return `<div class="k6-st ${(o && o.cls) || ''}" data-k="${(o && o.key) || ''}"><i>${(o && o.ek) || ''}</i>${h(e[0], 0)}${h(e[1], 1)}<span>=</span><span class="${c[2] || ''}">${S(e[2])}</span><em>${(o && o.not) || ''}</em></div>`;
    }
    const taslak = (x) => `<div class="k6-tab">${x}</div>`;
    const hes = (x) => `<div class="k6-hes" data-k="h${x.length}">${x}</div>`;
    // Matris: satırlar [[yazı, anahtar, sınıf], ...]
    const mat = (l, cls) => `<span class="k6-mat ${cls || ''}" style="grid-template-columns:repeat(${l[0].length},auto)">${l.flat().map(([x, a, c]) => `<span ${a ? `data-k="${a}"` : ''} class="${c || ''}">${x}</span>`).join('')}</span>`;
    const dz = (...x) => `<div class="k6-dz">${x.join('')}</div>`;
    const op = (x) => `<span class="k6-op">${x}</span>`;
    function kur() {
      const [a, b, e, c, d, f] = k;
      const D0 = t(a * d - b * c);
      const D1 = t(e * d - b * f);
      const D2 = t(a * f - e * c);
      const F = [];
      const ekle = (msg, h) => F.push({ msg, h });
      const X = mat([[[VS(ad[0])]], [[VS(ad[1])]]]);
      const B = (c0) => mat([[[S(e), 'e', c0]], [[S(f), 'f', c0]]]);
      const A = (s) => mat([[[S(a), 'a', s && s[0]], [S(b), 'b', s && s[1]]], [[S(c), 'c', s && s[2]], [S(d), 'd', s && s[3]]]]);
      const det = (q, s) => mat([[[S(q[0]), '', s && s[0]], [S(q[1]), '', s && s[1]]], [[S(q[2]), '', s && s[2]], [S(q[3]), '', s && s[3]]]], 'det');
      const detH = (q) => `${Pz(q[0])}·${Pz(q[3])} − ${Pz(q[1])}·${Pz(q[2])} = ${S(q[0] * q[3])} − ${Pz(t(q[1] * q[2]))}`;
      const takim = taslak(sat([a, b, e], { ek: '(1)', key: 's1' }) + sat([c, d, f], { ek: '(2)', key: 's2' }));
      const neden0 = () => {
        const bos = (!a && !b && e) || (!c && !d && f);
        const ay = !bos && !D1 && !D2;
        return ay
          ? '<b>Sonsuz çözüm.</b> İkinci denklem birincinin katı, yeni bilgi yok. Büyük olasılıkla aynı düğümün ya da referansın KCL\'sini tekrar yazdın.'
          : '<b>Çözüm yok.</b> Denklemler çelişiyor: sol taraflar birbirinin katı, sağ taraflar değil. KCL\'de bir terimi ya da işareti kontrol et.';
      };
      const son = () => {
        const [x, y] = [D1 / D0, D2 / D0];
        const s = (p, q, r, i) => `<p>(${i}) ${Pz(p)}·${Pz(x)} + ${Pz(q)}·${Pz(y)} = ${S(t(p * x + q * y))} ${Math.abs(p * x + q * y - r) < 1e-6 * (1 + Math.abs(r)) ? '✓' : '✗'}</p>`;
        ekle(`<b>Sağla.</b> Bulduklarını <b>iki</b> denklemde de yerine koy. Üç yol da aynı sonuca varır: ${VS(ad[0])} ${t(x * 100) % 1 ? '≈' : '='} ${say(x)} V, ${VS(ad[1])} ${t(y * 100) % 1 ? '≈' : '='} ${say(y)} V.`, takim + `<div class="k6-hes dar" data-k="sag">${s(a, b, e, 1)}${s(c, d, f, 2)}</div>`);
      };
      const detSifir = () => {
        ekle('Çözmeden önce determinanta bak: çapraz çarpımların farkı.', dz(op('Δ ='), det([a, b, c, d], ['k1', 'k2', 'k2', 'k1']), op('= ' + detH([a, b, c, d]) + ' = <b>0</b>')));
        ekle('Δ = 0: sıfıra bölünmez, tek bir çözüm yok. ' + neden0(), takim + hes('Δ = 0'));
      };
      if (yol === 'yok') {
        ekle('İki denklem, iki bilinmeyen. Bilinmeyenleri aynı sıraya dizdik. Hedef: birini <b>yok etmek</b>.', takim);
        const sifir = [a, b, c, d].some((x) => !x);
        if (!D0 && sifir) detSifir();
        else {
          let i; // yok edilecek bilinmeyen
          let y; // önce bulunan bilinmeyenin değeri
          let geri; // yerine konacak satır
          if (sifir) {
            const s1 = !a || !b;
            const [p, q, r] = s1 ? [a, b, e] : [c, d, f];
            i = p ? 1 : 0;
            y = r / (p || q);
            ekle(`${s1 ? 1 : 2}. denklemde zaten tek bilinmeyen var, çarpmaya gerek yok.`, takim + hes(`${VS(ad[1 - i])} = ${bol(r, p || q)}`));
            geri = s1 ? 2 : 1;
          } else {
            const aday = [[a, c, 0], [b, d, 1]].map(([p, q, s]) => {
              const tam = Number.isInteger(p) && Number.isInteger(q);
              const L = tam ? okek(Math.abs(p), Math.abs(q)) : Math.abs(p * q);
              let [m1, m2] = [L / Math.abs(p), L / Math.abs(q)];
              if (p * q > 0) m2 === 1 && m1 !== 1 ? (m1 = -m1) : (m2 = -m2);
              return { s, m1: t(m1), m2: t(m2), puan: (Math.abs(m1) !== 1) * 1e6 + (Math.abs(m2) !== 1) * 1e6 + Math.max(Math.abs(m1), Math.abs(m2)) };
            });
            const w = aday[1].puan < aday[0].puan ? aday[1] : aday[0];
            i = w.s;
            const s1 = [a, b, e].map((x) => t(x * w.m1));
            const s2 = [c, d, f].map((x) => t(x * w.m2));
            const top = s1.map((x, j) => t(x + s2[j]));
            const cl = i ? ['', 'sil'] : ['sil', ''];
            const ne = [[1, w.m1], [2, w.m2]].filter(([, m]) => m !== 1).map(([s, m]) => `${s}. satırı ${S(m)} ile`).join(', ');
            const iki = (z) => sat(s1, { ek: '(1)', key: 's1', not: w.m1 !== 1 ? '× ' + Pz(w.m1) : '', c: z }) + sat(s2, { ek: '(2)', key: 's2', not: w.m2 !== 1 ? '× ' + Pz(w.m2) : '', c: z });
            const [u1, u2] = i ? [b, d] : [a, c];
            ekle(`${VS(ad[i])} katsayıları ${S(u1)} ve ${S(u2)}. ${ne ? ne.charAt(0).toUpperCase() + ne.slice(1) + ' çarpınca' : 'Çarpmaya gerek yok,'} ${S(s1[i])} ve ${S(s2[i])} ${ne ? 'olur' : 'zaten var'}: <b>birbirinin tersi</b>. Sağ tarafı da çarpmayı unutma.`, taslak(iki(i ? ['', 'par'] : ['par', ''])));
            const bitti = !D0;
            ekle(
              bitti ? `Topla. İki bilinmeyen birden gitti, <b>0 = ${S(top[2])}</b> kaldı. ` + neden0() : `Taraf tarafa topla. ${VS(ad[i])} gider, tek bilinmeyen kalır.`,
              taslak(iki(bitti ? ['sil', 'sil'] : cl) + sat(top, { ek: 'topla', key: 'top', cls: 'top' }))
            );
            if (bitti) return P.load(F);
            y = top[2] / top[1 - i];
            ekle(`Katsayıya böl.`, taslak(sat(top, { ek: 'topla', key: 'top' })) + hes(`${VS(ad[1 - i])} = ${bol(top[2], top[1 - i])}`));
            geri = Math.abs(u2) < Math.abs(u1) ? 2 : 1;
          }
          const [p, q, r] = geri === 1 ? [a, b, e] : [c, d, f];
          const [kx, ky] = i ? [q, p] : [p, q]; // kx: aranan bilinmeyenin katsayısı
          const sag = t(r - ky * y);
          ekle(`Geri koy: ${VS(ad[1 - i])} değerini (${geri}) numaralı denklemde yerine yaz. ${VS(ad[i])} kalır.`,
            taslak(sat([p, q, r], { ek: `(${geri})`, key: 's' + geri, c: i ? ['par', ''] : ['', 'par'] })) +
              hes(`${kx === 1 ? '' : kx === -1 ? '−' : S(kx)}${VS(ad[i])} = ${S(r)} − ${Pz(ky)}·${Pz(y)} = ${S(sag)}`) + `<div class="k6-hes" data-k="sn">${VS(ad[i])} = ${bol(sag, kx)}</div>`);
          son();
        }
      } else if (yol === 'cramer') {
        ekle('Matris biçimi: her satır bir denklem, her sütun bir bilinmeyen.', dz(A(), X, op('='), B()));
        if (!D0) detSifir();
        else {
          ekle(`<b>Ana determinant.</b> Sol üstten sağ alta inen köşegeni çarp: ${Pz(a)}·${Pz(d)} = ${S(a * d)}.`, dz(op('Δ ='), det([a, b, c, d], ['k1', '', '', 'k1']), op(`= ${S(a * d)} − …`)));
          ekle(`Öbür köşegeni çarp ve <b>çıkar</b>: ${Pz(b)}·${Pz(c)} = ${S(t(b * c))}. Eksi eksi artı eder, parantezi unutma.`, dz(op('Δ ='), det([a, b, c, d], ['', 'k2', 'k2', '']), op(`= ${S(a * d)} − ${Pz(t(b * c))} = <b>${S(D0)}</b>`)));
          ekle(`<b>${VS(ad[0])} için 1. sütun</b> yerine sağ tarafı koy, determinantı al.`, dz(op('Δ<sub>1</sub> ='), det([e, b, f, d], ['deg', '', 'deg', '']), op(`= ${detH([e, b, f, d])} = <b>${S(D1)}</b>`)));
          ekle(`<b>${VS(ad[1])} için 2. sütun</b> yerine sağ tarafı koy. 1. sütun eski hâline döner.`, dz(op('Δ<sub>2</sub> ='), det([a, e, c, f], ['', 'deg', '', 'deg']), op(`= ${detH([a, e, c, f])} = <b>${S(D2)}</b>`)));
          ekle('Ana determinanta böl.', hes(`${VS(ad[0])} = ${kesir('Δ<sub>1</sub>', 'Δ')} = ${bol(D1, D0)}`) + `<div class="k6-hes" data-k="y">${VS(ad[1])} = ${kesir('Δ<sub>2</sub>', 'Δ')} = ${bol(D2, D0)}</div>`);
          son();
        }
      } else {
        ekle('A·X = B. İki tarafı <b>soldan</b> A<sup>−1</sup> ile çarparsan X = A<sup>−1</sup>·B kalır.', dz(A(), X, op('='), B()));
        if (!D0) detSifir();
        else {
          ekle(`Önce determinant: ${detH([a, b, c, d])} = <b>${S(D0)}</b>. Sıfır değil, ters matris var.`, dz(op('A ='), A(['k1', 'k2', 'k2', 'k1']), op(`Δ = <b>${S(D0)}</b>`)));
          ekle(`Köşegendekiler <b>yer değiştirir</b>: ${S(a)} ile ${S(d)}.`, dz(mat([[[S(d), 'd', 'k1'], [S(b), 'b']], [[S(c), 'c'], [S(a), 'a', 'k1']]])));
          const T = (s) => mat([[[S(d), 'd', s[0]], [S(-b + 0), 'b', s[1]]], [[S(-c + 0), 'c', s[2]], [S(a), 'a', s[3]]]]);
          const bd = op(kesir('1', S(D0)));
          ekle('Öbür ikisi yerinde kalır, <b>işaret değiştirir</b>. Hepsi Δ\'ya bölünür.', dz(op('A<sup>−1</sup> ='), bd, T(['', 'k2', 'k2', ''])));
          ekle('B ile çarp. <b>1. satır × sütun</b>: karşılıklı çarp, topla.', dz(bd, T(['deg', 'deg', '', '']), B('deg')) + hes(`${Pz(d)}·${Pz(e)} + ${Pz(-b + 0)}·${Pz(f)} = <b>${S(D1)}</b>`));
          ekle('<b>2. satır × sütun.</b>', dz(bd, T(['', '', 'deg', 'deg']), B('deg')) + hes(`${Pz(-c + 0)}·${Pz(e)} + ${Pz(a)}·${Pz(f)} = <b>${S(D2)}</b>`));
          ekle('Δ\'ya böl. Bu iki sayı Cramer\'deki Δ<sub>1</sub> ve Δ<sub>2</sub> ile aynıdır.', dz(X, op('='), bd, mat([[[S(D1)]], [[S(D2)]]])) + hes(`${VS(ad[0])} = ${bol(D1, D0)}`) + `<div class="k6-hes" data-k="y">${VS(ad[1])} = ${bol(D2, D0)}</div>`);
          son();
        }
      }
      P.load(F);
    }
    giris();
    kur();
  };

  // ================================================================ 4) süperdüğüm balonu
  V.reg.superdugum = function (host) {
    const c = kart(host, 'Süperdüğüm balonu ve kısıt', 'k6');
    const z = { acik: false, Vs: 2, ters: false, R: 10, sok: false };
    const r0 = satir(c);
    const bB = dugme(r0, 'Balonu aç', () => {
      z.acik = !z.acik;
      yaz('balon');
    }, 'primary');
    dugme(r0, 'Kaynağın kutuplarını çevir', () => {
      z.ters = !z.ters;
      yaz('kutup');
    });
    const bS = dugme(r0, 'İçerideki direnci sök', () => {
      z.sok = !z.sok;
      yaz('R');
    });
    const s = sahne(c, 'k6-buyuk');
    const kay = el('div', 'k1-kaylar');
    c.append(kay);
    kaydir(kay, 'Gerilim kaynağı', { min: 0, max: 12, step: 0.5, val: 2, yaz: (v) => say(v) + ' V' }, (v) => {
      z.Vs = v;
      yaz('Vs');
    });
    const kR = kaydir(kay, 'İçerideki direnç R', { min: 1, max: 100, val: 10, yaz: (v) => say(v) + ' Ω' }, (v) => {
      z.R = v;
      z.sok = false;
      yaz('R');
    });
    const den = el('div', 'k6-top');
    const kut = el('div', 'k6-kutular');
    const ac = canli();
    c.append(den, kut, ac);
    let once = null;
    function hesap() {
      const R = z.sok ? Infinity : z.R;
      const dl = S610.dal.filter((d) => !(z.sok && d.id === 'Rx')).map((d) => {
        if (d.id === 'Rx') return { ...d, R, et: say(R) + ' Ω' };
        if (d.id === 'Vs') return { ...d, d: z.Vs, et: say(z.Vs) + ' V', u: z.ters ? ['a', 'b'] : ['b', 'a'], y0: z.ters ? 'sol' : 'sag' };
        return d;
      });
      const q = D.dugumCoz(dl);
      return { dl, a: q.V.a, b: q.V.b, iR: (q.V.a - q.V.b) / R, Is: q.I.Vs * (z.ters ? 1 : -1), i2: q.I.R2, i4: q.I.R4 };
    }
    function yaz(ne) {
      const q = hesap();
      const [a, b] = [VS('V_a'), VS('V_b')];
      const [yu, al] = z.ters ? ['a', 'b'] : ['b', 'a']; // artı ve eksi uçtaki düğüm
      bB.textContent = z.acik ? 'Balonu kapat' : 'Balonu aç';
      bB.setAttribute('aria-pressed', z.acik);
      bS.textContent = z.sok ? 'Direnci geri tak' : 'İçerideki direnci sök';
      kR.el.classList.toggle('k6-pasif', z.sok);
      const v = { ...S610, dal: q.dl };
      if (z.sok) v.tel = [S610.tel[0], [[105, 244], [105, 48], [180, 48]], [[240, 48], [315, 48], [315, 244]]];
      const sin = ['I2', 'R2', 'R4', 'I7'];
      const cls = {};
      if (z.acik) sin.forEach((k) => (cls[k] = k === 'I2' ? 'gir' : 'cik'));
      if (z.acik) ['Rx', 'Vs'].forEach((k) => (cls[k] = 'soluk'));
      const bul = (id) => q.dl.find((d) => d.id === id);
      let u = D.ok(158, 110, 'sag', z.acik ? 'soluk' : 'k6-obil') + D.yazi(158, 130, z.acik ? 'I_s' : 'I_s = ?', z.acik ? 'dv-k' : 'k6-bil');
      if (z.acik) {
        // sınır kesişimleri: 2 A'in teli ve 7 A'in teli yatay, dirençler dikey keser
        u += [[72, 110], [105, 154], [315, 154], [348, 110]].map(([x, y]) => `<circle class="k6-kes-n" cx="${x}" cy="${y}" r="7"/>`).join('');
        u += D.ok(54, 110, 'sag', 'k6-ogir') + D.ok(105, 225, 'asagi', 'k6-ocik') + D.ok(315, 225, 'asagi', 'k6-ocik') + D.ok(367, 110, 'sag', 'k6-ocik');
        u += D.yazi(210, 10, 'süperdüğüm', 'k6-sup');
      } else u += ucOku(bul('I2'), 'a', false, 'soluk') + ucOku(bul('I7'), 'b', true, 'soluk', 32 + 12);
      s.innerHTML = ciz(v, {
        alt: z.acik ? balon(S610.balon[0], 1, ne === 'balon' ? 'yeni' : '') : '',
        dal: cls, ust: u, yazi: { a: z.acik ? 'k6-nv' : '', b: z.acik ? 'k6-nv' : '' }, dug: z.acik ? {} : { a: 'na', b: 'nb' },
        ad: z.acik ? { a: `a: ${say(q.a)} V`, b: `b: ${say(q.b)} V` } : {},
      }, z.acik ? `Balon açık. Va ${say(q.a)} volt, Vb ${say(q.b)} volt` : 'Balon kapalı. Kaynağın akımı bilinmiyor');
      const kes = (x) => `<span class="k6-git ${z.acik ? 'gitti' : ''} ${ne === 'balon' ? 'yeni' : ''}">${x}</span>`;
      const tR = z.sok ? '' : kes(kesir(`${a} − ${b}`, say(z.R)));
      const Is = `<span class="k6-git is ${z.acik ? 'gitti' : ''} ${ne === 'balon' ? 'yeni' : ''}">${VS('I_s')}</span>`;
      const va = kesir(a, '2');
      const vb = kesir(b, '4');
      const kisit = `${VS('V_' + yu)} = ${VS('V_' + al)} + ${say(z.Vs)}`;
      den.innerHTML =
        `<div><small>a düğümü</small><span>2 = ${va} + ${tR ? tR + ' + ' : ''}${Is}</span></div><div><small>b düğümü</small><span>${tR ? tR + ' + ' : ''}${Is} = ${vb} + 7</span></div>` +
        (z.acik ? `<div class="top"><small>Topla: balonun KCL'si</small><span>2 = ${va} + ${vb} + 7</span></div><div class="top kis"><small>Kısıt (+ uç ${yu === 'a' ? "a'da" : "b'de"})</small><span>${kisit}</span></div>` : '');
      kut.innerHTML = [
        ['Denklem', '2'], ['Bilinmeyen', z.acik ? `2: ${a}, ${b}` : `3: ${a}, ${b}, ${VS('I_s')}`, z.acik ? '' : 'bil'],
        ...(z.acik ? [[a, say(q.a) + ' V'], [b, say(q.b) + ' V'], [VS('I_s') + ' (sonradan)', say(q.Is, 3) + ' A']] : []),
      ].map(([x, y, k]) => `<div class="${k || ''}"><span>${x}</span><b>${y}</b></div>`).join('');
      const son = {
        balon: 'Balon iki düğümü tek bölge yaptı. İki denklemi toplayınca kaynağın akımı ve içerideki direncin akımı iki tarafta da vardı, <b>ikisi de gitti</b>. Geriye sınırı kesen dört dal kaldı. Eksilen denklemin yerine <b>kısıt</b> geldi.',
        kutup: `Kutuplar değişti, artı uç artık ${yu} tarafında. KCL aynı kaldı, yalnız kısıt değişti: ${kisit}. Artı taraf yüksek taraftır.`,
        Vs: !once || once.a === q.a ? '' : `Kısıt değişti, ${yu} artık ${al} düğümünden ${say(z.Vs)} V yüksek. KCL aynı. Yeni farkla ${a} ve ${b} birlikte ayarlandı.`,
        R: `Düğüm gerilimleri <b>kıpırdamadı</b>. ${z.sok ? 'Direnç yokken de sonuç aynı: o zaten KCL\'de yazılmıyordu.' : `R'nin akımı (${say(Math.abs(q.iR), 3)} A) balonun içinde dönüyor, sınırı kesmiyor.`} Yalnız kaynağın akımı değişti: ${VS('I_s')} = ${say(q.Is, 3)} A.`,
      }[ne];
      if (!z.acik)
        ac.innerHTML = `<p>${VS('I_s')} akımını Ohm kanunuyla bulamayız: kaynağın direnci yok, üzerinde yazan ${say(z.Vs)} V akım hakkında bir şey söylemez. <b>İki denklem, üç bilinmeyen.</b> ${ne && ne !== 'balon' ? 'Sayıları değiştirmek bunu düzeltmiyor. ' : ''}Balonu aç.</p>`;
      else
        ac.innerHTML =
          (z.Vs ? '' : '<p class="k1-not">0 V\'luk kaynak teldir: iki düğüm gerçekten tek düğüm olur, gerilimleri eşittir.</p>') +
          (son && !(ne === 'Vs' && !z.Vs) ? `<p>${son}</p>` : '') +
          `<p class="k1-h"><b>Çöz.</b> KCL'yi 4 ile çarp: 2${a} + ${b} = −20. Kısıtı koy: ${z.ters ? `2(${b} + ${say(z.Vs)}) + ${b}` : `2${a} + ${a} + ${say(z.Vs)}`} = −20, ${z.ters ? b : a} = ${say(z.ters ? q.b : q.a)} V.</p>` +
          `<p class="k1-h"><b>Sağla.</b> ${topla([q.i2, q.i4, 7])} = ${say(q.i2 + q.i4 + 7)} A çıkıyor, 2 A giriyor. Tuttu.</p>` +
          `<p class="k1-kck">Kaynağın akımı istenirse en sonda a düğümünden bulunur: ${VS('I_s')} = 2 − ${par(q.i2)}${z.sok ? '' : ` − ${par(q.iR, 3)}`} = ${say(q.Is, 3)} A (a'dan b'ye).</p>`;
      once = q;
    }
    yaz();
  };

  // ================================================================ 5) kaç denklem? antrenmanı
  // Gerilim kaynaklarının birbirine bağladığı düğümleri topla; 0'a bağlı küme bilinen, öbürleri KCL yazılan bölge
  function sayim(v) {
    const N = Object.keys(v.dug).length;
    const kv = v.dal.filter((d) => d.tip.endsWith('V'));
    let kume = Object.keys(v.dug).map((k) => [k]);
    kv.forEach((d) => {
      const [p, q] = d.u.map((k) => kume.find((x) => x.includes(k)));
      if (p !== q) kume = kume.filter((x) => x !== p && x !== q).concat([[...p, ...q].sort()]);
    });
    const bilinen = kume.find((x) => x.includes('0')).filter((k) => k !== '0');
    const kcl = kume.filter((x) => !x.includes('0')).sort((x, y) => (x[0] < y[0] ? -1 : 1));
    const sup = kcl.filter((x) => x.length > 1);
    return { N, kv, bilinen, kcl, sup, tur: !kv.length ? 'yok' : !sup.length ? 'ref' : bilinen.length ? 'iki' : 'sup', kisit: kv.length };
  }
  V.reg.denklemSay = function (host) {
    const L = [S62, S67, S66, V62, S610, S611, S612, S613, V64];
    const c = kart(host, 'Kaç kısıt, kaç KCL antrenmanı', 'k6');
    const bas = el('div', 'k1-bas', '<b></b><span class="k1-puan"></span>');
    c.append(bas);
    const s = sahne(c, 'k6-buyuk');
    const soru = el('div', 'k6-sorular');
    const ac = canli();
    const r = satir(c);
    c.insertBefore(soru, r);
    c.insertBefore(ac, r);
    const TUR = [['yok', 'Gerilim kaynağı yok'], ['ref', 'Referansa bağlı'], ['sup', 'Süperdüğüm'], ['iki', 'İkisi de var']];
    const SR = [
      ['tur', '1. Gerilim kaynağının türü', TUR],
      ['kisit', '2. Kısıt sayısı', [0, 1, 2, 3].map((x) => [x, x])],
      ['kcl', '3. KCL sayısı', [0, 1, 2, 3, 4, 5].map((x) => [x, x])],
    ];
    let i = 0;
    let dogru = 0;
    let top = 0;
    let q;
    let cv;
    const bSon = dugme(r, 'Sıradaki devre', () => {
      i = (i + 1) % L.length;
      if (!i) dogru = top = 0;
      yeni();
      const f = soru.querySelector('button');
      if (f) f.focus({ preventScroll: true });
    }, 'primary');
    dugme(r, 'Devreyi atla', () => {
      i = (i + 1) % L.length;
      if (!i) dogru = top = 0;
      yeni();
    });
    const kume = (x) => (x.length > 1 ? `{${x.join(', ')}}` : x[0]);
    function yeni() {
      q = sayim(L[i]);
      cv = {};
      ciziver();
    }
    function cevap(k, x) {
      if (k in cv) return;
      cv[k] = x;
      top++;
      if (String(x) === String(dg(k))) dogru++;
      ciziver(k);
    }
    const dg = (k) => (k === 'kcl' ? q.kcl.length : q[k]);
    const kaynakYaz = () =>
      q.kv.map((d) => (d.u.includes('0') ? `<b>${VS(d.et)}</b>: bir ucu referansta, ${d.u.find((k) => k !== '0')} düğümünün gerilimi hazır.` : `<b>${VS(d.et)}</b>: ${d.u.join(' ile ')} arasında, ikisi de referans değil. Süperdüğüm.`)).join(' ');
    function neden(k) {
      const x = cv[k];
      const ok = String(x) === String(dg(k));
      const bagI = L[i].dal.some((d) => d.tip === 'cI');
      let t = '';
      if (k === 'tur') {
        t = q.kv.length ? kaynakYaz() : 'Devrede gerilim kaynağı yok.' + (bagI ? ' Baklavanın içinde <b>ok</b> var: bu bağımlı <b>akım</b> kaynağıdır, KCL\'de ifadesiyle yazılır.' : ' Bütün kaynaklar dairenin içinde ok taşıyor: akım kaynağı.');
        if (q.kv.length && bagI) t += ' Baklavadaki kaynak ise ok taşıyor: bağımlı akım kaynağı, kısıt getirmez.';
        if (q.sup.some((u) => u.length > 2)) t += ' İki kaynak ortak bir düğümde birleştiği için tek balon olur.';
      } else if (k === 'kisit') {
        t = `Her gerilim kaynağı bir kısıt getirir: N<sub>v</sub> = ${q.kisit}.`;
        if (!ok && bagI && x > q.kisit) t = 'Kısıtı yalnız <b>gerilim</b> kaynağı getirir. Bağımlı akım kaynağı kısıt değil, KCL terimidir. ' + t;
        else if (!ok && q.kv.some((d) => d.tip === 'cV') && x < q.kisit) t = 'Bağımlı gerilim kaynağını da say. ' + t;
        else if (!ok && x < q.kisit) t = 'Referansa bağlı kaynak da kısıttır. ' + t;
      } else {
        t = `KCL = N − 1 − N<sub>v</sub> = ${q.N} − 1 − ${q.kisit} = <b>${q.kcl.length}</b>.`;
        if (!ok) t = (x === q.N ? 'Referansta KCL yazılmaz. ' : x === q.N - 1 ? 'Gerilim kaynaklarını düşmedin. ' : x > q.kcl.length ? 'Fazla saydın. ' : 'Eksik saydın. ') + t;
      }
      return `<p><span class="k6-${ok ? 'evet' : 'hayir'}">${ok ? 'Doğru.' : 'Olmadı.'}</span> ${t}</p>`;
    }
    function ciziver(yeniK) {
      const v = L[i];
      const bitti = SR.every(([k]) => k in cv);
      bas.querySelector('b').textContent = `Devre ${i + 1} / ${L.length}: ${v.ad}`;
      bas.querySelector('.k1-puan').textContent = top ? `Doğru cevap: ${dogru} / ${top}` : '';
      const dug = {};
      if (bitti) {
        dug[0] = 'n0';
        q.bilinen.forEach((k) => (dug[k] = 'nbil'));
        q.kcl.filter((x) => x.length === 1).forEach((x) => (dug[x[0]] = 'nkcl'));
        q.sup.forEach((x, j) => x.forEach((k) => (dug[k] = 'nb' + (j + 1))));
      }
      const kvc = {};
      if ('tur' in cv) q.kv.forEach((d) => (kvc[d.id] = 'kay'));
      s.innerHTML = ciz(v, { dug, dal: kvc, alt: bitti ? (v.balon || []).map((b, j) => balon(b, j + 1, 'yeni')).join('') : '' }, `${v.ad} devresi${bitti ? `: ${q.kisit} kısıt, ${q.kcl.length} KCL` : ''}`);
      soru.innerHTML = '';
      SR.forEach(([k, ad, sec], j) => {
        const g = el('div', 'k6-soru', `<span>${ad}</span>`);
        const ks = el('div');
        ks.setAttribute('role', 'group');
        ks.setAttribute('aria-label', ad);
        sec.forEach(([x, t]) => {
          const b = dugme(ks, String(t), () => cevap(k, x));
          b.disabled = k in cv || (j > 0 && !(SR[j - 1][0] in cv));
          if (k in cv) {
            if (String(x) === String(dg(k))) b.classList.add('evet');
            else if (x === cv[k]) b.classList.add('hayir');
          }
        });
        g.append(ks);
        soru.append(g);
      });
      bSon.disabled = !bitti;
      bSon.textContent = i === L.length - 1 ? 'Baştan başla' : 'Sıradaki devre';
      if (yeniK) {
        const f = bitti ? bSon : [...soru.querySelectorAll('button')].find((b) => !b.disabled);
        if (f) f.focus({ preventScroll: true });
      }
      if (!yeniK) ac.innerHTML = '<p>Önce gerilim kaynağını bul: <b>+ ve −</b> taşıyan daire ya da baklava. Sonra iki ucunun nereye bağlı olduğuna bak.</p>';
      else ac.innerHTML = neden(yeniK);
      if (bitti) {
        ac.innerHTML += `<p>N = ${q.N}. ${q.kcl.length > 1 ? 'KCL yazılacak yerler' : 'KCL yazılacak yer'}: <b>${q.kcl.map(kume).join(' · ')}</b>.${q.bilinen.length ? ` Gerilimi hazır: <b>${q.bilinen.join(', ')}</b>.` : ''} Sağlama: ${q.kisit} + ${q.kcl.length} = ${q.N - 1} = N − 1.</p>` +
          `<p class="k6-aciklama">${q.kcl.some((x) => x.length === 1) ? '<span><i class="nkcl"></i>KCL yazılan düğüm</span>' : ''}${q.bilinen.length ? '<span><i class="nbil"></i>gerilimi hazır</span>' : ''}${q.sup.map((x, j) => `<span><i class="b${j + 1}"></i>süperdüğüm ${kume(x)}</span>`).join('')}<span><i class="n0"></i>referans</span></p>` +
          (i === L.length - 1 ? `<p class="k1-not">Dokuz devre bitti. Doğru cevap: ${dogru} / ${top}.</p>` : '');
      }
    }
    yeni();
  };

  V.reg.superdugum.devreler = [S62, S63, S66, S67, V62, S610, S611, S612, S613, V64]; // sayısal denetim için
  V.reg.denklemSay.sayim = sayim;
  V.reg.kclKur.sade = sadeKcl;
})();

/* Konu 7 arayüzleri: gozFark, kvlKur, supergoz, yontemSec */
(function () {
  'use strict';
  const V = window.BZV;
  const D = V.D;
  const el = V.el;
  const { say, kart, kaydir, secim, dugme, canli } = D;
  const M = (s) => D.html(s); // "I_1" → italik I, alt simge 1
  const par = (x, b) => (x < 0 ? `(${say(x, b)})` : say(x, b));
  const YON = { yukari: 'yukarı', asagi: 'aşağı', sol: 'sola', sag: 'sağa' };
  const NEREDEN = { yukari: 'alttan', asagi: 'üstten', sol: 'sağdan', sag: 'soldan' };
  const UST = { yukari: 'üst', asagi: 'alt', sol: 'sol', sag: 'sağ' };
  const kutu = (c, etiket, cls) => {
    const d = el(etiket, cls);
    c.append(d);
    return d;
  };
  const sahne = (c) => kutu(c, 'div', 'viz-stage k1-sahne k7-sahne');
  const satir = (c) => kutu(c, 'div', 'viz-row k1-sat');

  // ================================================================ devre modeli
  // Eleman: u = uçlar (V'de önce + uç, I'da ok u[0]→u[1]). yon: V'de + ucun yönü, I'da ok, dirençte 'dik' ya da 'yat'.
  // Bağımlı kaynakta kat: değerin göz akımları cinsinden katsayıları, ceviri: okuyana gösterilen açıklama.
  const e = (id, tip, u, x, y, yon, et, yer, ek) => ({ id, tip, u: u.split(' '), x, y, yon, et, yer, ...ek });
  const dik = (d) => d.yon === 'dik' || d.yon === 'yukari' || d.yon === 'asagi';
  const g = (cx, cy, kare, yol) => ({ cx, cy, kare, yol: yol.split(' ').map((p) => p.split(':')) });

  const DEV = {
    '7.2': {
      ad: 'Soru 7.2', s: 'I', b: 'mA', w: 440, h: 235,
      tel: [[[60, 40], [380, 40], [380, 200], [60, 200], [60, 40]], [[220, 40], [220, 200]]], dug: [[220, 40], [220, 200]],
      el: [e('Vs', 'V', 'a 0', 60, 120, 'yukari', '12 V', 'sol', { d: 12 }), e('Ra', 'R', 'a m', 140, 40, 'yat', '6 kΩ', 'ust', { R: 6 }), e('Ro', 'R', 'm 0', 220, 120, 'dik', '6 kΩ', 'sag', { R: 6 }), e('Rb', 'R', 'm b', 300, 40, 'yat', '3 kΩ', 'ust', { R: 3 }), e('V3', 'V', 'b 0', 380, 120, 'yukari', '3 V', 'sag', { d: 3 })],
      goz: [g(140, 122, [60, 40, 220, 200], 'Vs:yukari Ra:sag Ro:asagi'), g(310, 122, [220, 40, 380, 200], 'Ro:yukari Rb:sag V3:asagi')],
    },
    '7.3': {
      ad: 'Soru 7.3', s: 'i', b: 'A', w: 440, h: 275,
      tel: [[[60, 40], [380, 40], [380, 240], [60, 240], [60, 40]], [[220, 40], [220, 240]]], dug: [[220, 40], [220, 240]],
      el: [e('Vs', 'V', 'a 0', 60, 140, 'yukari', '15 V', 'sol', { d: 15 }), e('R5', 'R', 'a m', 140, 40, 'yat', '5 Ω', 'ust', { R: 5 }), e('Ro', 'R', 'm x', 220, 92, 'dik', '10 Ω', 'sag', { R: 10 }), e('Vo', 'V', 'x 0', 220, 184, 'yukari', '10 V', 'sag', { d: 10 }), e('R6', 'R', 'm c', 300, 40, 'yat', '6 Ω', 'ust', { R: 6 }), e('R4', 'R', 'c 0', 380, 140, 'dik', '4 Ω', 'sag', { R: 4 })],
      goz: [g(140, 142, [60, 40, 220, 240], 'Vs:yukari R5:sag Ro:asagi Vo:asagi'), g(315, 142, [220, 40, 380, 240], 'Vo:yukari Ro:yukari R6:sag R4:asagi')],
    },
    '7.4': {
      ad: 'Soru 7.4', s: 'i', b: 'A', w: 440, h: 295,
      tel: [[[60, 40], [380, 40], [380, 260], [60, 260], [60, 40]], [[220, 40], [220, 260]], [[220, 150], [380, 150]]], dug: [[220, 40], [220, 150], [380, 150], [220, 260]],
      el: [e('Vs', 'V', 'a 0', 60, 150, 'yukari', '24 V', 'sol', { d: 24 }), e('R10', 'R', 'a m', 220, 98, 'dik', '10 Ω', 'sol', { R: 10 }), e('R12', 'R', 'm 0', 220, 205, 'dik', '12 Ω', 'sol', { R: 12 }), e('R4', 'R', 'm n', 300, 150, 'yat', '4 Ω', 'ust', { R: 4 }), e('R24', 'R', 'a n', 380, 95, 'dik', '24 Ω', 'sag', { R: 24 }), e('E', 'cV', 'n 0', 380, 205, 'yukari', '4I_o', 'sag', { kat: { 1: 4, 2: -4 }, terim: '4I_o', ceviri: 'I_o = i_1 − i_2, çünkü I_o ile i_1 aşağı, i_2 yukarı gidiyor. Kaynağın değeri 4(i_1 − i_2).' })],
      ok: [[220, 60, 'asagi', 'I_o', 236, 60, 'start']],
      goz: [g(122, 152, [60, 40, 220, 260], 'Vs:yukari R10:asagi R12:asagi'), g(303, 92, [220, 40, 380, 150], 'R10:yukari R24:asagi R4:sol'), g(300, 212, [220, 150, 380, 260], 'R12:yukari R4:sag E:asagi')],
    },
    '7.5': {
      ad: 'Soru 7.5', s: 'i', b: 'A', w: 440, h: 295,
      tel: [[[60, 40], [380, 40], [380, 260], [60, 260], [60, 40]], [[60, 150], [380, 150]], [[220, 150], [220, 260]]], dug: [[60, 150], [220, 150], [380, 150], [220, 260]],
      el: [e('Vs', 'V', 's 0', 60, 205, 'yukari', '16 V', 'sol', { d: 16 }), e('R6', 'R', 's n', 220, 40, 'yat', '6 Ω', 'ust', { R: 6 }), e('R4', 'R', 's m', 140, 150, 'yat', '4 Ω', 'ust', { R: 4 }), e('R8', 'R', 'm n', 300, 150, 'yat', '8 Ω', 'ust', { R: 8 }), e('R2', 'R', 'm 0', 220, 205, 'dik', '2 Ω', 'sag', { R: 2 }), e('E', 'cV', '0 n', 380, 205, 'asagi', '10i_o', 'sag', { kat: { 3: 10 }, terim: '10i_o', ceviri: 'i_o = i_3, çünkü sol üst kol yalnız 3. göze ait ve ikisi de yukarı gidiyor. Kaynağın değeri 10i_3.' })],
      ok: [[60, 95, 'yukari', 'i_o', 44, 95, 'end']],
      goz: [g(140, 212, [60, 150, 220, 260], 'Vs:yukari R4:sag R2:asagi'), g(310, 212, [220, 150, 380, 260], 'R2:yukari R8:sag E:asagi'), g(220, 98, [60, 40, 380, 150], 'R6:sag R8:sol R4:sol')],
    },
    '7.6': {
      ad: 'Soru 7.6', s: 'I', b: 'mA', w: 440, h: 295,
      tel: [[[60, 40], [380, 40], [380, 260], [60, 260], [60, 40]], [[60, 150], [220, 150]], [[220, 40], [220, 260]]], dug: [[60, 150], [220, 150], [220, 40], [220, 260]],
      el: [e('I4', 'I', 'l u', 140, 40, 'sag', '4 mA', 'ust', { d: 4 }), e('Ra', 'R', 'l m', 140, 150, 'yat', '4 kΩ', 'ust', { R: 4 }), e('Rb', 'R', 'u m', 220, 95, 'dik', '2 kΩ', 'sag', { R: 2 }), e('I2', 'I', 'l 0', 60, 205, 'asagi', '2 mA', 'sol', { d: 2 }), e('Rc', 'R', 'm 0', 220, 205, 'dik', '4 kΩ', 'sag', { R: 4 }), e('R6', 'R', 'u x', 380, 95, 'dik', '6 kΩ', 'sag', { R: 6 }), e('V3', 'V', '0 x', 380, 205, 'asagi', '3 V', 'sag', { d: 3 })],
      goz: [g(140, 96, [60, 40, 220, 150], 'I4:sag Rb:asagi Ra:sol'), g(140, 212, [60, 150, 220, 260], 'I2:yukari Ra:sag Rc:asagi'), g(315, 152, [220, 40, 380, 260], 'Rc:yukari Rb:yukari R6:asagi V3:asagi')],
    },
    '7.7': {
      ad: 'Soru 7.7', s: 'I', b: 'mA', w: 440, h: 295,
      tel: [[[60, 40], [380, 40], [380, 260], [60, 260], [60, 40]], [[60, 150], [380, 150]], [[220, 40], [220, 260]]], dug: [[60, 150], [220, 150], [380, 150], [220, 40], [220, 260]],
      el: [e('I4', 'I', 'l u', 60, 95, 'yukari', '4 mA', 'sol', { d: 4 }), e('Rb', 'R', 'u m', 220, 95, 'dik', '2 kΩ', 'sol', { R: 2 }), e('F', 'cI', 'u r', 380, 95, 'asagi', 'V_x/2k', 'sag', { kat: { 3: 1, 1: -1 }, terim: 'V_x/2', ceviri: 'V_x = 2(I_3 − I_1), çünkü soldaki 2 kΩ\'da sağa giden I_3, sola giden I_1. Buradan I_2 = I_3 − I_1.' }), e('Ra', 'R', 'l m', 140, 150, 'yat', '2 kΩ', 'ust', { R: 2 }), e('Rd', 'R', 'm r', 300, 150, 'yat', '1 kΩ', 'ust', { R: 1 }), e('E', 'cV', 'l 0', 60, 205, 'yukari', '1k·I_x', 'sol', { kat: { 4: 1, 2: -1 }, terim: 'I_x', ceviri: 'I_x = I_4 − I_2, çünkü sağdaki 1 kΩ\'da sağa giden I_4, sola giden I_2.' }), e('Rc', 'R', 'm 0', 220, 205, 'dik', '1 kΩ', 'sol', { R: 1 }), e('Vs', 'V', 'r 0', 380, 205, 'yukari', '12 V', 'sag', { d: 12 })],
      ok: [[252, 150, 'sag', 'I_x', 252, 168, 'middle']], yazi: [[112, 168, '+'], [140, 168, 'V_x'], [168, 168, '−']],
      goz: [g(130, 90, [60, 40, 220, 150], 'I4:yukari Rb:asagi Ra:sol'), g(300, 90, [220, 40, 380, 150], 'Rb:yukari F:asagi Rd:sol'), g(130, 217, [60, 150, 220, 260], 'E:yukari Ra:sag Rc:asagi'), g(300, 217, [220, 150, 380, 260], 'Rc:yukari Rd:sag Vs:asagi')],
    },
    '7.8': {
      ad: 'Soru 7.8', s: 'i', b: 'A', w: 500, h: 295,
      tel: [[[50, 150], [50, 40], [180, 40], [180, 150]], [[50, 150], [440, 150], [440, 260], [50, 260], [50, 150]], [[180, 150], [180, 260]], [[310, 150], [310, 260]]], dug: [[50, 150], [180, 150], [310, 150], [180, 260], [310, 260]],
      el: [e('R2a', 'R', 'p t', 115, 40, 'yat', '2 Ω', 'ust', { R: 2 }), e('I5', 'I', 'p t', 115, 150, 'sag', '5 A', 'ust', { d: 5 }), e('R6', 'R', 'p 0', 50, 205, 'dik', '6 Ω', 'sol', { R: 6 }), e('F', 'cI', 't 0', 180, 205, 'asagi', '3I_o', 'sag', { kat: { 4: -3 }, terim: '3I_o', ceviri: 'I_o yukarı, i_4 aşağı: I_o = −i_4.' }), e('R4', 'R', 't u', 245, 150, 'yat', '4 Ω', 'ust', { R: 4 }), e('R8', 'R', 'u 0', 310, 205, 'dik', '8 Ω', 'sag', { R: 8 }), e('R2b', 'R', 'u w', 375, 150, 'yat', '2 Ω', 'ust', { R: 2 }), e('V10', 'V', 'w 0', 440, 215, 'yukari', '10 V', 'sag', { d: 10 })],
      ok: [[440, 174, 'yukari', 'I_o', 455, 172, 'start']],
      goz: [g(115, 92, [50, 40, 180, 150], 'R2a:sag I5:sol'), g(112, 215, [50, 150, 180, 260], 'R6:yukari I5:sag F:asagi'), g(262, 215, [180, 150, 310, 260], 'F:yukari R4:sag R8:asagi'), g(384, 215, [310, 150, 440, 260], 'R8:yukari R2b:sag V10:asagi')],
    },
    '8.2': {
      ad: 'Bölüm 8.2', s: 'i', b: 'A', w: 440, h: 235,
      tel: [[[60, 40], [380, 40], [380, 200], [60, 200], [60, 40]], [[220, 40], [220, 200]]], dug: [[220, 40], [220, 200]],
      el: [e('Vs', 'V', 'a 0', 60, 120, 'yukari', '24 V', 'sol', { d: 24 }), e('R2', 'R', 'a m', 140, 40, 'yat', '2 Ω', 'ust', { R: 2 }), e('R4', 'R', 'm 0', 300, 40, 'yat', '4 Ω', 'ust', { R: 4 }), e('Is', 'I', '0 m', 220, 120, 'yukari', '3 A', 'sag', { d: 3 })],
      goz: [g(135, 122, [60, 40, 220, 200], 'Vs:yukari R2:sag Is:asagi'), g(315, 122, [220, 40, 380, 200], 'Is:yukari R4:sag')],
    },
  };
  const bul = (v, id) => v.el.find((d) => d.id === id);
  // Elemanın bulunduğu gözler: [göz sırası, o gözde yürüyüş yönü]
  const gozler = (v, id) => v.goz.flatMap((q, k) => q.yol.filter(([i]) => i === id).map(([, y]) => [k, y]));
  // Gözün KVL'sindeki terim: {kat: göz akımı katsayıları, sbt: sabit}
  function terim(v, k, id, yon) {
    const d = bul(v, id);
    const kat = {};
    if (d.tip === 'R') {
      kat[k + 1] = d.R;
      gozler(v, id).forEach(([m]) => m !== k && (kat[m + 1] = -d.R));
      return { kat, sbt: 0 };
    }
    const s = D.artidanGirer(d.yon, yon) ? 1 : -1;
    if (d.kat) for (const [i, x] of Object.entries(d.kat)) kat[i] = s * x;
    return { kat, sbt: d.kat ? 0 : s * d.d, s };
  }
  const topla = (l) => {
    const o = { kat: {}, sbt: 0 };
    l.forEach((q) => {
      o.sbt += q.sbt;
      for (const [i, x] of Object.entries(q.kat)) o.kat[i] = (o.kat[i] || 0) + x;
    });
    return o;
  };
  // Akım kaynaklarını sınıflar, KVL yazılacak göz kümelerini bulur ve bütün takımı çözer
  function coz(v) {
    const N = v.goz.length;
    let kume = v.goz.map((_, k) => [k]);
    const dis = [];
    const ortak = [];
    const sat = []; // {kat, sag}
    v.el.filter((d) => d.tip.endsWith('I')).forEach((d) => {
      const G = gozler(v, d.id);
      const kat = {};
      G.forEach(([k, y]) => (kat[k + 1] = y === d.yon ? 1 : -1));
      if (d.kat) for (const [i, x] of Object.entries(d.kat)) kat[i] = (kat[i] || 0) - x;
      sat.push({ kat, sag: d.kat ? 0 : d.d });
      if (G.length === 1) dis.push([d.id, G[0][0]]);
      else {
        ortak.push([d.id, G[0][0], G[1][0]]);
        const [a, b] = G.map(([k]) => kume.find((x) => x.includes(k)));
        if (a !== b) kume = kume.filter((x) => x !== a && x !== b).concat([[...a, ...b].sort()]);
      }
    });
    const kvl = kume.filter((x) => !x.some((k) => dis.some(([, m]) => m === k))).sort((a, b) => a[0] - b[0]);
    kvl.forEach((x) => {
      const q = topla(x.flatMap((k) => v.goz[k].yol.filter(([id]) => !bul(v, id).tip.endsWith('I')).map(([id, y]) => terim(v, k, id, y))));
      sat.push({ kat: q.kat, sag: -q.sbt });
    });
    const A = sat.map((r) => [...Array(N)].map((_, i) => r.kat[i + 1] || 0).concat(r.sag));
    for (let c = 0; c < N; c++) {
      let m = c;
      for (let i = c; i < N; i++) if (Math.abs(A[i][c]) > Math.abs(A[m][c])) m = i;
      [A[c], A[m]] = [A[m], A[c]];
      for (let i = 0; i < N; i++)
        if (i !== c) {
          const f = A[i][c] / A[c][c];
          for (let j = c; j <= N; j++) A[i][j] -= f * A[c][j];
        }
    }
    // Düğüm sayısı: yalnız iki direnci birleştiren ara noktalar sayılmaz
    const uc = {};
    v.el.forEach((d) => d.u.forEach((p) => (uc[p] = uc[p] || []).push(d.tip)));
    const n = Object.values(uc).filter((t) => !(t.length === 2 && t.every((x) => x === 'R'))).length;
    const Nv = v.el.filter((d) => d.tip.endsWith('V')).length;
    return { I: A.map((r, i) => r[N] / r[i]), dis, ortak, kvl, N, Ni: sat.length - kvl.length, n, Nv, dugum: n - 1 - Nv };
  }

  // ================================================================ çizim
  // Saat yönünde (ters ise tersine) göz oku
  function gozOku(cx, cy, r, ad, cls, ters) {
    const a = (d) => [cx + r * Math.cos((d * Math.PI) / 180), cy - r * Math.sin((d * Math.PI) / 180)];
    const [b, s] = ters ? [-20, 200] : [200, -20];
    const [x0, y0] = a(b);
    const [x1, y1] = a(s);
    return `<g class="k7-goz ${cls || ''}"><path d="M${x0.toFixed(1)},${y0.toFixed(1)} A${r},${r} 0 1 ${ters ? 0 : 1} ${x1.toFixed(1)},${y1.toFixed(1)}"/><path class="uc" d="M-6,-5 L6,0 L-6,5 Z" transform="translate(${x1.toFixed(1)},${(y1 + 2).toFixed(1)}) rotate(${ters ? 105 : 75})"/>${D.yazi(cx, cy, ad, 'k7-gad')}</g>`;
  }
  const YER = { sol: [-27, 0, 'end'], sag: [27, 0, 'start'], ust: [0, -27, 'middle'], alt: [0, 26, 'middle'] };
  function elCiz(d, cls) {
    const [dx, dy, h] = YER[d.yer];
    const r = d.tip === 'R';
    const kay = r && dx ? Math.sign(dx) * 17 : dx;
    const s = r ? D.direnc(d.x, d.y, { dik: dik(d), cls: (dik(d) ? 'k7-dk ' : 'k7-yt ') + cls }) : D.kaynak(d.x, d.y, d.tip, d.yon, { cls });
    return s + D.yazi(d.x + kay, d.y + (r && dy ? Math.sign(dy) * 19 : dy * 1.12), d.et, 'k7-et ' + (cls || ''), h);
  }
  // o: {kare: {göz: sınıf}, el: {id: sınıf}, goz: {göz: sınıf}, deger: göz akımları yazılsın mı, ust}
  function ciz(v, o, ad) {
    let s = '';
    v.goz.forEach((q, k) => {
      const c = o.kare && o.kare[k];
      if (c) s += `<rect class="k7-kare ${c}" x="${q.kare[0]}" y="${q.kare[1]}" width="${q.kare[2] - q.kare[0]}" height="${q.kare[3] - q.kare[1]}"/>`;
    });
    s += v.tel.map((t) => D.tel(t)).join('') + v.dug.map(([x, y]) => D.dugum(x, y)).join('');
    s += v.el.map((d) => elCiz(d, (o.el && o.el[d.id]) || '')).join('');
    (v.ok || []).forEach(([x, y, yon, t, tx, ty, h]) => (s += D.ok(x, y, yon, 'k7-kon') + D.yazi(tx, ty, t, 'k7-kad', h)));
    (v.yazi || []).forEach(([x, y, t]) => (s += D.yazi(x, y, t, 'k7-kad')));
    v.goz.forEach((q, k) => (s += gozOku(q.cx, q.cy, 21, `${v.s}_${k + 1}`, (o.goz && o.goz[k]) || '')));
    return D.svg(v.w, v.h, s + (o.ust || ''), ad);
  }

  // ================================================================ 1) göz akımları ve ortak kolda fark
  V.reg.gozFark = function (host) {
    const c = kart(host, 'Göz akımları ve ortak koldaki fark', 'k7');
    const z = { a: 5, b: 3, ters: false, bak: 'goz' };
    secim(c, 'Neye bakıyorsun?', [['goz', 'Göz akımları'], ['dal', 'Gerçek dal akımları']], 'goz', (k) => {
      z.bak = k;
      yaz();
    });
    const iki = kutu(c, 'div', 'k1-iki k7-iki');
    const sol = sahne(iki);
    const ac = canli();
    iki.append(ac);
    const kay = kutu(c, 'div', 'k1-kaylar');
    const ka = kaydir(kay, 'Sol göz akımı', { min: -6, max: 6, step: 0.5, val: 5, yaz: (v) => say(v) + ' A' }, (v) => {
      z.a = v;
      yaz();
    });
    const kb = kaydir(kay, 'Sağ göz akımı', { min: -6, max: 6, step: 0.5, val: 3, yaz: (v) => say(v) + ' A' }, (v) => {
      z.b = v;
      yaz();
    });
    const r = satir(c);
    const bT = dugme(r, 'Sağ gözün okunu çevir', () => {
      z.ters = !z.ters;
      yaz();
    }, 'primary-soft');
    dugme(r, 'İki akımı eşitle', () => {
      z.b = z.a;
      z.ters = false;
      kb.set(z.b);
      yaz();
    });
    dugme(r, 'Başa dön', () => {
      Object.assign(z, { a: 5, b: 3, ters: false });
      ka.set(5);
      kb.set(3);
      yaz();
    });
    function yaz() {
      const { a, b, ters } = z;
      const saatB = ters ? -b : b; // sağ göz akımının saat yönündeki değeri
      const f = a - saatB; // ortak kolda aşağı akan
      bT.setAttribute('aria-pressed', ters);
      const T = [[60, 45], [380, 45], [380, 215], [60, 215], [60, 45]];
      let s = D.tel(T) + D.tel([[220, 45], [220, 215]]);
      const hiz = (x) => (x ? 12 + 11 * Math.abs(x) : 0);
      const ak = (n, x, cls) => D.yuk(x < 0 ? [...n].reverse() : n, hiz(x), cls);
      const goz = z.bak === 'goz';
      if (goz) {
        const ic = (x0, x1) => [[x0 + 12, 203], [x0 + 12, 57], [x1 - 12, 57], [x1 - 12, 203], [x0 + 12, 203]];
        s += `<rect class="k7-kare bir" x="60" y="45" width="160" height="170"/><rect class="k7-kare iki" x="220" y="45" width="160" height="170"/>`;
        s += ak(ic(60, 220), a, 'k7-y1') + ak(ic(220, 380), saatB, 'k7-y2');
      } else s += ak([[220, 215], [60, 215], [60, 45], [220, 45]], a) + ak([[220, 45], [380, 45], [380, 215], [220, 215]], saatB) + ak([[220, 45], [220, 215]], f);
      s += D.dugum(220, 45) + D.dugum(220, 215);
      s += D.kutu(60, 130, '', { dik: true }) + D.kutu(380, 130, '', { dik: true }) + D.direnc(140, 45, { cls: 'k7-yt' }) + D.direnc(300, 45, { cls: 'k7-yt' }) + D.direnc(220, 130, { dik: true, cls: 'k7-dk' });
      if (goz) {
        s += gozOku(140, 132, 24, 'I_1', 'bir') + gozOku(300, 132, 24, 'I_2', 'iki', ters);
        if (a) s += D.ok(197, 178, a > 0 ? 'asagi' : 'yukari', 'k7-o1') + D.yazi(185, 178, say(Math.abs(a)), 'k7-a1', 'end');
        if (b) s += D.ok(243, 178, saatB > 0 ? 'yukari' : 'asagi', 'k7-o2') + D.yazi(255, 178, say(Math.abs(b)), 'k7-a2', 'start');
      } else {
        if (a) s += D.ok(90, 45, a > 0 ? 'sag' : 'sol');
        s += D.yazi(95, 25, say(Math.abs(a)) + ' A', 'dv-akim');
        if (b) s += D.ok(350, 45, saatB > 0 ? 'sag' : 'sol');
        s += D.yazi(345, 25, say(Math.abs(b)) + ' A', 'dv-akim');
        if (f) s += D.ok(220, 183, f > 0 ? 'asagi' : 'yukari');
        s += D.yazi(236, 183, say(Math.abs(f)) + ' A', 'dv-akim', 'start');
      }
      sol.innerHTML = D.svg(440, 235, s, goz ? `Göz akımları: I1 ${say(a)} A, I2 ${say(b)} A` : `Ortak kolda ${say(Math.abs(f))} A ${f > 0 ? 'aşağı' : f < 0 ? 'yukarı' : ''}`);
      const bag = ters ? '+' : '−';
      const y = (x) => (x > 0 ? 'aşağı' : 'yukarı');
      let t = `<p class="k1-hukum">Ortak kolda ${f ? `${say(Math.abs(f))} A ${y(f)}` : 'akım yok'}</p>`;
      t += `<p class="k1-h">Aşağı akan = ${M('I_1')} ${bag} ${M('I_2')} = ${par(a)} ${bag} ${par(b)} = <b>${say(f)} A</b></p>`;
      if (a && b) {
        t += `<p>${M('I_1')} ortak kolda <b>${y(a)}</b>, ${M('I_2')} <b>${y(-saatB)}</b> gidiyor. `;
        t += a * saatB > 0 ? 'Yönler zıt, birbirini azaltırlar.' : 'Yönler aynı, akımlar üst üste eklenir.';
        t += '</p>';
      } else t += '<p>Göz akımlarından biri 0. Ortak koldan yalnız öbürü geçiyor.</p>';
      if (ters) t += '<p class="k1-not">Sağ gözün oku saat yönünün tersine çevrildi. Ortak kolda iki ok da aşağı bakıyor, bu yüzden formülde eksi yerine <b>artı</b> var.</p>';
      else if (!f && a) t += '<p class="k1-not">İki göz akımı eşit. Ortak dirençten akım geçmiyor, gerilimi 0 V. Dıştaki kollarda ise akım sürüyor.</p>';
      else if (f < 0) t += '<p class="k1-not">Sonuç eksi: aşağı doğru yazdık ama gerçek akım yukarı.</p>';
      const gir = [], cik = [];
      (a > 0 ? gir : cik).push(Math.abs(a));
      (saatB > 0 ? cik : gir).push(Math.abs(b));
      (f > 0 ? cik : gir).push(Math.abs(f));
      const top = (l) => l.filter((x) => x).map((x) => say(x)).join(' + ') || '0';
      if (!goz) t += `<p class="k1-kck">Üst orta düğümde KCL: giren ${top(gir)}, çıkan ${top(cik)}. Göz akımlarıyla yazınca bu denge kendiliğinden tutar.</p>`;
      else t += '<p class="k1-kck">Bunlar hesap için varsayılan akımlar. Ampermetrenin ne okuyacağını görmek için “Gerçek dal akımları”na geç.</p>';
      ac.innerHTML = t;
    }
    yaz();
  };

  // ================================================================ 2) KVL'yi terim terim kur
  const birles = (kat, s) => {
    const l = Object.entries(kat).filter(([, x]) => Math.abs(x) > 1e-12);
    return l.map(([i, x], j) => `${x < 0 ? (j ? ' − ' : '−') : j ? ' + ' : ''}${Math.abs(x) === 1 ? '' : say(Math.abs(x))}${s}_${i}`).join('') || '0';
  };
  function secenek(v, k, id, yon) {
    const d = bul(v, id);
    const I = `${v.s}_${k + 1}`;
    const G = gozler(v, id);
    if (d.tip === 'R') {
      const R = d.R === 1 ? '1·' : say(d.R);
      if (G.length === 1)
        return [
          { t: `+${R}${I}`, ok: 1, n: `Bu direnç yalnız ${k + 1}. gözde. ${I} ile aynı yönde yürüyorsun, akım + uçtan giriyor. İlk gördüğün işaret +.` },
          { t: `−${R}${I}`, n: 'Göz akımıyla aynı yönde yürüyorsun. Akım dirence her zaman + uçtan girer, önce + görürsün.' },
        ];
      const J = `${v.s}_${G.find(([m]) => m !== k)[0] + 1}`;
      const T = D.ters(yon);
      return [
        { t: `+${R}(${I} − ${J})`, ok: 1, n: `Ortak kolda ${YON[yon]} yürüyorsun. Burada ${I} ${YON[yon]}, ${J} ${YON[T]} gidiyor. Ev sahibi ${I} önce yazılır.` },
        { t: `+${R}(${J} − ${I})`, n: `Bu, ${YON[T]} akan akım. Sen ${k + 1}. gözde ${YON[yon]} yürüyorsun. Ev sahibi ${I} önce gelmeli.` },
        { t: `+${R}${I}`, n: `Bu kol ortak. Buradan ${J} de geçiyor, onu unuttun.` },
      ];
    }
    const s = D.artidanGirer(d.yon, yon) ? '+' : '−';
    const T = s === '+' ? '−' : '+';
    const ad = d.kat ? d.terim : say(d.d);
    const o = [
      { t: s + ad, ok: 1, n: `Kaynağa ${NEREDEN[yon]} giriyorsun. ${UST[D.ters(yon)][0].toLocaleUpperCase('tr') + UST[D.ters(yon)].slice(1)} ucunda ${s} var, ilk gördüğün işaret ${s}.${d.ceviri ? ' Şimdi kontrol büyüklüğünü çevir: ' + d.ceviri : ''}` },
      { t: T + ad, n: `Kaynağın ${UST[D.ters(yon)]} ucuna bak: önce onu görüyorsun. İşareti ${T} değil.` },
    ];
    if (d.kat) o.push({ t: '0 (bağımlı kaynak yazılmaz)', n: 'Bağımlı gerilim kaynağı da KVL\'de bir gerilimdir, atlanmaz. Değerini göz akımlarıyla yazacağız.' });
    return o;
  }
  // Dış kolunda akım kaynağı olan göz: KVL yok, akım okunur
  function disSecenek(v, k, id) {
    const d = bul(v, id);
    const y = v.goz[k].yol.find(([i]) => i === id)[1];
    const I = `${v.s}_${k + 1}`;
    const ayni = y === d.yon;
    const ad = d.kat ? d.terim : say(d.d);
    const son = `Kaynağın oku ${YON[d.yon]}, ${I} bu kolda ${YON[y]} gidiyor`;
    return [
      { t: `${I} = ${ayni ? '' : '−'}${ad}`, ok: 1, n: `${son}: ${ayni ? 'aynı yön, artı' : 'ters yön, eksi'}. Bu gözün denklemi budur, KVL yazılmaz.${d.ceviri ? ' ' + d.ceviri : ''}` },
      { t: `${I} = ${ayni ? '−' : ''}${ad}`, n: `${son}. Yönler ${ayni ? 'aynı' : 'ters'}, işareti yeniden düşün.` },
      { t: 'Bu gözde de KVL yaz', n: 'Akım kaynağının gerilimini bilmiyoruz. KVL yazarsan yeni bir bilinmeyen eklenir. Bu kol yalnız bu göze ait, akımı doğrudan oku.' },
    ];
  }
  V.reg.kvlKur = function (host) {
    const c = kart(host, 'KVL denklemini terim terim kur', 'k7');
    const z = { d: '7.2', k: 0, i: 0, bitti: [], uyari: '', son: '' };
    secim(c, 'Devre', ['7.2', '7.3', '7.4', '7.5', '7.6', '7.7'].map((k) => [k, DEV[k].ad]), '7.2', (k) => kur(k, 0));
    const gs = kutu(c, 'div', 'k7-gs');
    const iki = kutu(c, 'div', 'k1-iki k7-iki');
    const sol = sahne(iki);
    const sag = kutu(iki, 'div', 'k7-sag');
    const den = kutu(sag, 'div', 'k7-denk');
    const soru = kutu(sag, 'p', 'k7-soru');
    const sec = kutu(sag, 'div', 'k7-sec');
    const ac = canli();
    c.append(ac);
    const r = satir(c);
    const bG = dugme(r, 'Doğrusunu göster', () => cevap(z.sc.findIndex((x) => x.ok), true));
    dugme(r, 'Bu gözü baştan kur', () => kur(z.d, z.k));
    const bS = dugme(r, 'Sıradaki göz', () => kur(z.d, (z.k + 1) % DEV[z.d].goz.length), 'primary-soft');
    function kur(d, k) {
      const yeni = d !== z.d || !gs.firstChild;
      Object.assign(z, { d, k, i: 0, bitti: [], uyari: '', son: '' });
      const v = DEV[d];
      z.q = coz(v);
      z.dis = z.q.dis.find(([, m]) => m === k);
      if (yeni) {
        gs.innerHTML = '';
        z.gsec = secim(gs, 'Göz', v.goz.map((_, i) => [String(i), `Göz ${i + 1}`]), '0', (x) => kur(z.d, +x));
      }
      z.gsec(String(k));
      hazir();
      yaz();
    }
    function hazir() {
      const v = DEV[z.d];
      z.adim = z.dis ? [z.dis[0]] : v.goz[z.k].yol.map(([id]) => id);
      if (z.i >= z.adim.length) return void (z.sc = []);
      const l = z.dis ? disSecenek(v, z.k, z.dis[0]) : secenek(v, z.k, ...v.goz[z.k].yol[z.i]);
      const kay = (z.i * 2 + z.k + 1) % l.length; // doğru şık hep aynı yerde durmasın
      z.sc = l.map((_, j) => l[(j + kay) % l.length]);
    }
    function cevap(j, goster) {
      const s = z.sc[j];
      if (!s) return;
      const odak = sag.contains(document.activeElement);
      if (s.ok) {
        z.bitti.push(s.t);
        z.i++;
        z.uyari = '';
        z.son = `<p><b class="k1-ak">${goster ? 'Doğrusu' : 'Doğru'}: ${M(s.t)}</b></p><p>${M(s.n)}</p>`;
        hazir();
      } else z.son = `<p><b class="k1-pa">Olmadı: ${M(s.t)}</b></p><p>${M(s.n)}</p>`;
      yaz();
      if (odak) (sec.querySelector('button') || bS).focus();
    }
    function yaz() {
      const v = DEV[z.d];
      const q = v.goz[z.k];
      const tamam = z.i >= z.adim.length;
      const cls = {};
      z.adim.forEach((id, j) => (cls[id] = j < z.i ? 'bitti' : j === z.i ? 'simdi' : ''));
      let ust = '';
      if (!tamam) {
        const id = z.adim[z.i];
        const d = bul(v, id);
        const yon = q.yol.find(([i]) => i === id)[1];
        const [dx, dy] = D.VEK[yon];
        // yürüyüş oku elemanın girişinde, gözün iç tarafında
        const icx = dik(d) ? Math.sign(q.cx - d.x) * 15 : 0;
        const icy = dik(d) ? 0 : Math.sign(q.cy - d.y) * 15;
        ust = D.ok(d.x - dx * 34 + icx, d.y - dy * 34 + icy, yon, 'k7-yur');
      }
      sol.innerHTML = ciz(v, { kare: { [z.k]: 'secili' }, el: cls, goz: { [z.k]: 'on' }, ust }, `${v.ad}, ${z.k + 1}. göz seçili`);
      const I = `${v.s}_${z.k + 1}`;
      if (z.dis) den.innerHTML = `<small>Göz ${z.k + 1}</small><span>${tamam ? M(z.bitti[0]) : M(I) + ' = ?'}</span>`;
      else {
        const t = z.bitti.map((x, j) => M(j ? x.replace(/^([+−])/, ' $1 ') : x.replace(/^\+/, ''))).join('');
        den.innerHTML = `<small>Göz ${z.k + 1}, KVL</small><span>${t}${tamam ? ' = 0' : (t ? ' + ' : '') + '<i class="k7-bos">?</i>'}</span>`;
      }
      sec.innerHTML = '';
      if (!tamam) {
        const d = bul(v, z.adim[z.i]);
        soru.innerHTML = z.dis ? `Bu gözün dış kolunda <b>${M(d.et)}</b> akım kaynağı var. Ne yaparsın?` : `Parlayan eleman: <b>${M(d.et)}</b> (${z.i + 1}/${z.adim.length}). Hangi terim?`;
        z.sc.forEach((s, j) => {
          const b = dugme(sec, '', () => cevap(j));
          b.innerHTML = M(s.t);
        });
      } else {
        soru.innerHTML = '<b>Göz tamam.</b>';
        if (z.dis) {
          const kom = z.q.I[z.k];
          sec.innerHTML = `<p class="k1-h">${M(I)} = <b>${say(kom)} ${v.b}</b></p>`;
        } else {
          const tr = q.yol.map(([id, y]) => terim(v, z.k, id, y));
          const tp = topla(tr);
          const deg = tr.map((x) => x.sbt + Object.entries(x.kat).reduce((s, [i, y]) => s + y * z.q.I[i - 1], 0));
          sec.innerHTML =
            `<p class="k1-h">Sadeleşmiş: <b>${M(birles(tp.kat, v.s))} = ${say(-tp.sbt)}</b></p>` +
            `<p class="k1-h k1-kck">Çözüm: ${z.q.I.map((x, i) => `${M(`${v.s}_${i + 1}`)} = ${say(x)}`).join(', ')} ${v.b}</p>` +
            `<p class="k1-h k1-kck">Sağlama: ${deg.map((x, i) => (i ? (x < 0 ? ' − ' : ' + ') + say(Math.abs(x)) : say(x))).join('')} = ${deg.every((x) => Math.abs(x * 100 - Math.round(x * 100)) < 1e-6) ? '' : '≈ '}0</p>`;
        }
      }
      bG.disabled = tamam;
      ac.innerHTML = z.son || `<p>${z.dis ? 'Önce akım kaynağının okunu göz akımının yönüyle karşılaştır.' : `Saat yönünde yürüyoruz. Küçük ok yürüyüş yönünü gösterir. Ev sahibi akım: <b>${M(I)}</b>.`}</p>`;
    }
    kur('7.2', 0);
  };

  // ================================================================ 3) süpergöz
  // yukarı akan kaynak için s = 1
  const sgHesap = (Vs, Is, s, R) => {
    const i1 = (Vs - 4 * s * Is) / 6;
    const i2 = (Vs + 2 * s * Is) / 6;
    return { i1, i2, v: 4 * i2 + R * s * Is };
  };
  V.reg.supergoz = function (host) {
    const c = kart(host, 'Süpergöz: aynı devreye üç bakış', 'k7');
    const z = { bak: 'ayri', Vs: 24, Is: 3, s: 1, R: 0 };
    let once = null;
    secim(c, 'Bakış', [['ayri', 'Ayrı ayrı göz'], ['super', 'Süpergöz'], ['dis', 'Dış çevre seç']], 'ayri', (k) => {
      z.bak = k;
      yaz('bak');
    });
    const iki = kutu(c, 'div', 'k1-iki k7-iki');
    const sol = sahne(iki);
    const den = kutu(iki, 'div', 'k7-kutu');
    const kay = kutu(c, 'div', 'k1-kaylar');
    kaydir(kay, 'Gerilim kaynağı', { min: 0, max: 48, step: 2, val: 24, yaz: (v) => say(v) + ' V' }, (v) => {
      z.Vs = v;
      yaz('Vs');
    });
    kaydir(kay, 'Akım kaynağı', { min: 0, max: 6, step: 0.5, val: 3, yaz: (v) => say(v) + ' A' }, (v) => {
      z.Is = v;
      yaz('Is');
    });
    kaydir(kay, 'Kaynağa seri direnç R', { min: 0, max: 10, val: 0, yaz: (v) => say(v) + ' Ω' }, (v) => {
      z.R = v;
      yaz('R');
    });
    const r = satir(c);
    dugme(r, 'Akım kaynağının okunu çevir', () => {
      z.s = -z.s;
      yaz('yon');
    }, 'primary-soft');
    const ac = canli();
    c.append(ac);
    const satr = (ad, t, cls) => `<div class="${cls || ''}"><small>${ad}</small><span>${t}</span></div>`;
    function yaz(ne) {
      const { Vs, Is, s, R, bak } = z;
      const q = sgHesap(Vs, Is, s, R);
      const b = bak;
      const sil = b !== 'ayri';
      let o = D.tel([[60, 40], [380, 40], [380, 215], [60, 215], [60, 40]]) + D.tel([[220, 40], [220, 215]], sil ? 'k7-sil' : '');
      if (b === 'super') o = `<rect class="k7-kare super" x="60" y="40" width="320" height="175"/>` + o;
      if (b === 'ayri') o = `<rect class="k7-kare bir" x="60" y="40" width="160" height="175"/><rect class="k7-kare iki" x="220" y="40" width="160" height="175"/>` + o;
      o += D.dugum(220, 40) + D.dugum(220, 215);
      const ky = R ? 158 : 128;
      const kc = b === 'super' ? 'soluk' : '';
      o += elCiz(e('Vs', 'V', 'a 0', 60, 128, 'yukari', say(Vs) + ' V', 'sol')) + elCiz(e('R2', 'R', 'a m', 140, 40, 'yat', '2 Ω', 'ust')) + elCiz(e('R4', 'R', 'm 0', 300, 40, 'yat', '4 Ω', 'ust'));
      o += elCiz(e('Is', 'I', '0 m', 220, ky, s > 0 ? 'yukari' : 'asagi', say(Is) + ' A', 'sag'), kc);
      if (R) o += elCiz(e('R', 'R', 'm x', 220, 84, 'dik', say(R) + ' Ω', 'sag'), kc);
      if (b === 'ayri') o += D.yazi(188, ky - 22, '+', 'k7-bil') + D.yazi(175, ky, 'v = ?', 'k7-bil') + D.yazi(188, ky + 22, '−', 'k7-bil');
      const yol = (cls) => `<polyline class="k7-yol ${cls}" points="196,197 90,197 90,62 362,62 362,197 254,197"/><path class="k7-yuc ${cls}" d="M8,-6 L-6,0 L8,6 Z" transform="translate(248,197)"/>`;
      if (b === 'dis') {
        o += yol('dis') + gozOku(145, 130, 22, 'I_a', 'bir') + D.yazi(318, 130, 'I_b', 'k7-ib') + D.yazi(318, 148, 'dış çevre', 'k7-ibk');
      } else {
        o += gozOku(b === 'super' ? 145 : 118, 130, 22, 'i_1', b === 'super' ? 'sup' : 'bir') + gozOku(312, 130, 22, 'i_2', b === 'super' ? 'sup' : 'iki');
        if (b === 'super') o += yol('sup') + D.yazi(145, 172, 'süpergöz', 'k7-sup');
      }
      sol.innerHTML = D.svg(440, 235, o, { ayri: 'Ortak kolda akım kaynağı, gerilimi bilinmiyor', super: 'Ortak kol atlandı, süpergöz dış çevreyi dolaşıyor', dis: 'Ia sol gözü, Ib dış çevreyi dolaşıyor' }[b]);
      const kis = s > 0 ? `i_2 − i_1 = ${say(Is)}` : `i_1 − i_2 = ${say(Is)}`;
      const ek = R ? (g) => ` + ${say(R)}(${g})` : () => '';
      const x = (t) => `<span class="k7-git">${M(t)}</span>`;
      if (b === 'ayri')
        den.innerHTML = satr('Göz 1', M(`−${say(Vs)} + 2i_1${ek('i_1 − i_2')} + `) + '<b class="k7-kir">v</b> = 0') + satr('Göz 2', '−<b class="k7-kir">v</b>' + M(`${ek('i_2 − i_1')} + 4i_2 = 0`)) + satr('Durum', `2 KVL, 3 bilinmeyen: ${M('i_1, i_2')}, <b class="k7-kir">v</b>`);
      else if (b === 'super')
        den.innerHTML =
          satr('İki gözü topla', `${M(`−${say(Vs)} + 2i_1`)}${R ? x(` + ${say(R)}(i_1 − i_2)`) : ''}${x(' + v')}${x(' − v')}${R ? x(` + ${say(R)}(i_2 − i_1)`) : ''}${M(' + 4i_2 = 0')}`) +
          satr('Süpergözde KVL', `<b>${M(`−${say(Vs)} + 2i_1 + 4i_2 = 0`)}</b>`, 'sup') + satr(`Kısıt (ok ${s > 0 ? 'yukarı' : 'aşağı'})`, `<b>${M(kis)}</b>`, 'sup') + satr('Çözüm', M(`i_1 = ${say(q.i1)} A, i_2 = ${say(q.i2)} A`));
      else
        den.innerHTML =
          satr('Kaynağın kolunda yalnız I_a var'.replace('I_a', '<i class="dv-i">I</i><sub>a</sub>'), M(`I_a = ${s > 0 && Is ? '−' : ''}${say(Is)} A`)) + satr('Dış çevrede KVL', `<b>${M(`−${say(Vs)} + 2(I_a + I_b) + 4I_b = 0`)}</b>`, 'dis') +
          satr('Çözüm', M(`I_b = ${say(q.i2)} A`)) + satr('Dal akımları', `2 Ω: ${M('I_a + I_b')} = ${say(q.i1)} A, 4 Ω: ${M('I_b')} = ${say(q.i2)} A`);
      const son = {
        ayri: `Akım kaynağının üzerinde yalnız akım yazar. Uçlarındaki <b class="k7-kir">v</b> gerilimini Ohm kanunuyla bulamayız. Her iki gözün KVL'sinde de bu bilinmeyen var: birinde +, öbüründe −.`,
        super: `İki KVL toplandı. <b class="k7-kir">v</b> bir kez artı, bir kez eksi olduğu için gitti${R ? ', seri direnç de öyle' : ''}. Kalan denklem dış yolun KVL'sidir. Eksilen denklemin yerini kısıt aldı: ortak kolda ${s > 0 ? 'yukarı giden <i>i</i><sub>2</sub>' : 'aşağı giden <i>i</i><sub>1</sub>'} okla aynı yönde, önce o yazılır.`,
        dis: `Süpergöz yerine çevreyi farklı seçtik. Kaynaktan yalnız ${M('I_a')} geçtiği için değeri hazır${s > 0 ? ', ok ters olduğundan eksi' : ''}. ${M('I_b')} ortak kola hiç uğramıyor, KVL'sinde v yok. 2 Ω'dan iki akım da <b>sağa</b> geçtiği için bu kez toplanırlar.`,
      }[b];
      let deg = '';
      if (once && ne === 'R') deg = `<p class="k1-not">R değişti. ${M('i_1')} ve ${M('i_2')} <b>kıpırdamadı</b>, çünkü kolun akımını kaynak belirliyor. Yalnız kaynağın gerilimi değişti: ${say(once.v)} V → ${say(q.v)} V.</p>`;
      if (once && ne === 'yon') deg = `<p class="k1-not">Ok döndü. Süpergözün KVL'si aynı kaldı, yalnız kısıtın işareti değişti: ${M(kis)}. ${M('i_1')}: ${say(once.i1)} → ${say(q.i1)} A, ${M('i_2')}: ${say(once.i2)} → ${say(q.i2)} A.</p>`;
      if (once && ne === 'Is') deg = `<p class="k1-not">${Is ? `İki göz akımının farkı her zaman ${say(Is)} A. Kaynak farkı sabitler, KVL ise ikisinin düzeyini belirler.` : 'Akım kaynağı 0 A: ortak kol açık devre gibi, iki göz akımı eşit.'}</p>`;
      if (once && ne === 'Vs') deg = `<p class="k1-not">İki akım birlikte ${q.i1 > once.i1 ? 'arttı' : q.i1 < once.i1 ? 'azaldı' : 'aynı kaldı'}, farkları hâlâ ${say(Is)} A.</p>`;
      ac.innerHTML = `<p>${son}</p>${deg}<p class="k1-kck">v sorulursa en sonda 2. gözden bulunur: v = 4${M('i_2')}${R ? M(` + ${say(R)}(i_2 − i_1)`) : ''} = ${say(q.v)} V. Üç bakışta da dal akımları aynı: 2 Ω'da ${say(q.i1)} A, 4 Ω'da ${say(q.i2)} A.</p>`;
      once = q;
    }
    yaz();
  };

  // ================================================================ 4) say ve yöntemi seç
  V.reg.yontemSec = function (host) {
    const c = kart(host, 'Denklem say, yöntemi seç', 'k7');
    const ust = kutu(c, 'div', 'k1-bas');
    ust.innerHTML = '<b class="k7-sad"></b><span class="k1-puan"></span>';
    const iki = kutu(c, 'div', 'k1-iki k7-iki');
    const sol = sahne(iki);
    const sag = kutu(iki, 'div', 'k7-sag');
    const soru = kutu(sag, 'p', 'k7-soru');
    const sec = kutu(sag, 'div', 'k7-sec k7-yan');
    const ac = canli();
    sag.append(ac);
    const r = satir(c);
    const bS = dugme(r, 'Sıradaki devre', () => yeni(), 'primary');
    const AD = Object.keys(DEV);
    let kalan = [];
    let v, q, a, dogru = 0, top = 0, gecmis;
    const liste = (l) => l.map((k) => k + 1).join(', ');
    function yeni() {
      if (!kalan.length) kalan = [...AD].sort(() => Math.random() - 0.5);
      v = DEV[kalan.pop()];
      q = coz(v);
      a = 0;
      gecmis = '';
      yaz();
    }
    const SORU = () => [
      {
        s: 'Akım kaynakları nerede?',
        l: [['yok', 'Akım kaynağı yok'], ['dis', 'Yalnız dış kolda'], ['ortak', 'Ortak kolda (süpergöz)']],
        d: q.ortak.length ? 'ortak' : q.dis.length ? 'dis' : 'yok',
        n: () => (q.ortak.length ? `Ortak kolda ${q.ortak.map(([id, x, y]) => `${M(bul(v, id).et)} (${x + 1}. ve ${y + 1}. göz)`).join(' ve ')}. Bu gözler süpergöz olur.` : q.dis.length ? `${q.dis.map(([id, k]) => `${M(bul(v, id).et)} yalnız ${k + 1}. gözde`).join(', ')}. Bu göz akımları hazır.` : 'Kaynakların içinde ok yok, hepsi gerilim kaynağı. Kısıt yazılmaz.'),
      },
      {
        s: `${q.N} göz var. Kaç KVL yazılır?`,
        l: [1, 2, 3, 4].map((x) => [String(x), String(x)]),
        d: String(q.N - q.Ni),
        n: () => `<i class="dv-i">N</i> − ${M('N_i')} = ${q.N} − ${q.Ni} = ${q.N - q.Ni}. ${q.kvl.map((x) => (x.length > 1 ? `Süpergöz (${liste(x)})` : `Göz ${x[0] + 1}`)).join(', ')} için KVL${q.Ni ? `, akım kaynakları için ${q.Ni} kısıt` : ''}.`,
      },
      {
        s: 'Hangi yöntemde daha az denklem çözersin?',
        l: [['d', 'Düğüm'], ['g', 'Göz'], ['e', 'Eşit']],
        d: q.dugum < q.N - q.Ni ? 'd' : q.dugum > q.N - q.Ni ? 'g' : 'e',
        n: () => `Düğüm: (${q.n} − 1) − ${q.Nv} = <b>${q.dugum}</b> KCL. Göz: <b>${q.N - q.Ni}</b> KVL. ${q.dugum < q.N - q.Ni ? 'Gerilim kaynakları düğüm yöntemini kısaltıyor.' : q.dugum > q.N - q.Ni ? 'Akım kaynakları göz yöntemini kısaltıyor.' : 'Soru neyi istiyorsa ona yakın olanı seç: gerilimse düğüm, akımsa göz.'}`,
      },
    ];
    function yaz() {
      const S = SORU();
      const bitti = a >= S.length;
      const kare = {};
      const cls = {};
      if (a > 0) {
        q.dis.forEach(([id, k]) => ((kare[k] = 'hazir'), (cls[id] = 'simdi')));
        q.ortak.forEach(([id, x, y]) => ((kare[x] = kare[x] || 'super'), (kare[y] = kare[y] || 'super'), (cls[id] = 'simdi')));
      }
      if (a > 1) q.kvl.forEach((x) => x.length === 1 && (kare[x[0]] = 'bir'));
      sol.innerHTML = ciz(v, { kare, el: cls }, `${v.ad} devresi, ${q.N} göz`);
      ust.querySelector('.k7-sad').textContent = v.ad + ' devresi';
      ust.querySelector('.k1-puan').textContent = top ? `Doğru: ${dogru} / ${top}` : '';
      sec.innerHTML = '';
      if (!bitti) {
        soru.innerHTML = `<b>${a + 1}/3.</b> ${S[a].s}`;
        S[a].l.forEach(([k, t]) => dugme(sec, t, () => cevap(k), 'primary-soft'));
      } else {
        soru.innerHTML = `<b>Bitti.</b> Göz akımları: ${q.I.map((x, i) => `${M(`${v.s}_${i + 1}`)} = ${say(x)}`).join(', ')} ${v.b}`;
      }
      ac.innerHTML = gecmis || '<p>Hesap yapma, yalnız say. Akım kaynağının içinde <b>ok</b>, gerilim kaynağının içinde <b>+ −</b> vardır.</p>';
    }
    function cevap(k) {
      const s = SORU()[a];
      const d = k === s.d;
      const odak = sec.contains(document.activeElement);
      top++;
      if (d) dogru++;
      gecmis = `<p><b class="${d ? 'k1-ak">Doğru.' : 'k1-pa">Yanlış.'}</b> ${d ? '' : `Doğrusu: ${s.l.find(([x]) => x === s.d)[1]}. `}${s.n()}</p>`;
      a++;
      yaz();
      if (odak) (sec.querySelector('button') || bS).focus();
    }
    yeni();
  };

  // sayısal denetim için (tex/dogrula/konu07.py)
  V.reg.kvlKur.veri = () => Object.entries(DEV).map(([ad, v]) => ({ ad, el: v.el, coz: coz(v), kvl: v.goz.map((x, k) => (x.yol.some(([id]) => bul(v, id).tip.endsWith('I')) ? null : topla(x.yol.map(([id, y]) => terim(v, k, id, y))))) }));
  V.reg.supergoz.hesap = sgHesap;
})();

/* Konu 8 arayüzleri: olcekle, altDevreKur, isaretDene, katkiTopla, gucAlan */
(function () {
  'use strict';
  const V = window.BZV;
  const D = V.D;
  const el = V.el;
  const { say, kart, kaydir, secim, dugme, canli } = D;
  const M = (s) => D.html(s); // "V_o" → italik V, alt simge o
  const par = (x, b) => (x < 0 ? `(${say(x, b)})` : say(x, b));
  const kutu = (c, etiket, cls) => {
    const d = el(etiket, cls);
    c.append(d);
    return d;
  };
  const sahne = (c) => kutu(c, 'div', 'viz-stage k1-sahne k8-sahne');
  const satir = (c) => kutu(c, 'div', 'viz-row k1-sat');
  const ekle = (ad, fn) => (V.reg[ad] = fn);

  // ================================================================ devre modeli
  // e(id, tip, uçlar, x1,y1, x2,y2, değer, etiket yeri, ek): kol (x1,y1)→(x2,y2), eleman ortada (ya da ek.o oranında).
  // Uçlar: V'de önce + uç, I'da ok u[0]→u[1]. Kolun ilk noktası da u[0]'dır. Direnç kΩ ise akımlar mA çıkar.
  const e = (id, tip, u, x1, y1, x2, y2, d, yer, ek) => ({ id, tip, u: u.split(' '), x1, y1, x2, y2, d, yer, ...ek });
  const yonu = (d) => (d.x1 === d.x2 ? (d.y2 > d.y1 ? 'asagi' : 'yukari') : d.x2 > d.x1 ? 'sag' : 'sol');
  const DEV = {
    '8.1': {
      ad: 'Soru 8.1', b: 'V', rb: 'Ω', ib: 'A', w: 440, h: 230, ist: 'v', hedef: { tip: 'v', id: 'R4', yan: 1 },
      el: [e('V6', 'V', 'a 0', 55, 40, 55, 190, 6, 'sol'), e('R8', 'R', 'a m', 55, 40, 230, 40, 8, 'ust'), e('R4', 'R', 'm 0', 230, 40, 230, 190, 4, 'sol'), e('I3', 'I', '0 m', 370, 190, 370, 40, 3, 'sag')],
      tel: [[[230, 40], [370, 40]], [[55, 190], [370, 190]]], dug: [[230, 40], [230, 190]],
      neden: { V6: '3 A’in yeri kopuk, 6 V’un önünde 8 Ω ve 4 Ω seri. Gerilim bölme: 6 · 4/12 = 2 V.', I3: '6 V’un yeri tel, 8 Ω ile 4 Ω paralel. 4 Ω’dan 3 · 8/12 = 2 A iner: 2 · 4 = 8 V.' },
    },
    '8.5': {
      ad: 'Soru 8.5', b: 'V', rb: 'kΩ', ib: 'mA', w: 470, h: 285, ist: 'V_o', hedef: { tip: 'v', id: 'R8', yan: 1 },
      el: [e('V36', 'V', 'a 0', 55, 40, 55, 245, 36, 'sol'), e('R6', 'R', 'a x', 55, 40, 220, 40, 6, 'ust'), e('Ro', 'R', 'x n', 220, 40, 220, 140, 4, 'sag'), e('V48', 'V', '0 n', 220, 245, 220, 140, 48, 'sag'), e('R4', 'R', 'x y', 220, 40, 385, 40, 4, 'ust'), e('R8', 'R', 'y 0', 385, 40, 385, 245, 8, 'sol')],
      tel: [[[55, 245], [385, 245]]], dug: [[220, 40], [220, 245]],
      neden: { V36: 'Ana akım 36/9 = 4 mA. Sağ kola 1 mA düşer ve 8 kΩ’dan aşağı iner, + uçtan girer: +8 V.', V48: '+ ucu altta. 48/8 = 6 mA alt hatta iner, 2 mA’i 8 kΩ’dan yukarı çıkar, − uçtan girer: −16 V.' },
    },
    '8.7': {
      ad: 'Soru 8.7', b: 'A', rb: 'Ω', ib: 'A', w: 450, h: 285, ist: 'i', hedef: { tip: 'i', id: 'R3' },
      el: [e('V24', 'V', 'l p', 55, 38, 215, 38, 24, 'ust'), e('R8', 'R', 'p b', 215, 38, 375, 38, 8, 'ust'), e('R4a', 'R', 'l a', 55, 125, 215, 125, 4, 'ust'), e('R4b', 'R', 'a b', 215, 125, 375, 125, 4, 'ust'), e('V12', 'V', 'l 0', 55, 125, 55, 245, 12, 'sol'), e('R3', 'R', 'a 0', 215, 125, 215, 245, 3, 'sol'), e('I3', 'I', '0 b', 375, 245, 375, 125, 3, 'sag')],
      tel: [[[55, 38], [55, 125]], [[375, 38], [375, 125]], [[55, 245], [375, 245]]], dug: [[55, 125], [215, 125], [375, 125], [215, 245]],
      neden: { I3: 'İki gerilim kaynağı tel oldu. Düğüm denklemleri orta düğümü 3 V verir: 3/3 = 1 A aşağı.', V24: '+ ucu solda olan 24 V akımı üst kolda sola iter. 3 Ω’dan 1 A yukarı geçer, oka ters: −1 A.', V12: '12 V’un + ucu üstte, akımı 3 Ω’dan aşağı iter: +2 A.' },
    },
    '8.9': {
      ad: 'Soru 8.9 (ödev)', b: 'V', rb: 'kΩ', ib: 'mA', w: 480, h: 285, ist: 'V_o', hedef: { tip: 'v', id: 'R1', yan: 1 },
      el: [e('I8', 'I', '0 a', 60, 245, 60, 125, 8, 'sol'), e('R3', 'R', 'a 0', 145, 125, 145, 245, 3, 'sag'), e('V12', 'V', 'b a', 270, 125, 145, 125, 12, 'alt'), e('R6', 'R', 'b 0', 270, 125, 270, 245, 6, 'sag'), e('R2', 'R', 'b c', 270, 125, 395, 125, 2, 'ust'), e('R1', 'R', 'c 0', 395, 125, 395, 245, 1, 'sol'), e('I2', 'I', 'a c', 145, 45, 395, 45, 2, 'ust')],
      tel: [[[60, 125], [145, 125]], [[145, 125], [145, 45]], [[395, 45], [395, 125]], [[60, 245], [395, 245]]], dug: [[145, 125], [270, 125], [395, 125], [145, 245], [270, 245]],
      neden: { V12: 'Akım kaynakları kopuk. Orta düğüm 12 · 2/5 = 4,8 V, bunun üçte biri 1 kΩ’a düşer: 1,6 V.', I8: '12 V’un yeri tel. 3, 6 ve 3 kΩ paralel, 1,2 kΩ eder: 9,6 V. Üçte biri 3,2 V.', I2: '2 mA sağ üst düğüme girer. 2/5’i 1 kΩ’dan iner: 0,8 mA · 1 kΩ = 0,8 V.' },
    },
    '8.10': {
      ad: 'Soru 8.10 (bağımlı)', b: 'V', rb: 'Ω', ib: 'A', w: 490, h: 230, ist: 'V_x', hedef: { tip: 'v', id: 'R4', yan: 1 },
      el: [e('V25', 'V', 'a 0', 58, 40, 58, 190, 25, 'sol'), e('R20', 'R', 'a x', 58, 40, 185, 40, 20, 'ust'), e('I5', 'I', '0 x', 185, 190, 185, 40, 5, 'sol'), e('R4', 'R', 'x 0', 300, 40, 300, 190, 4, 'sol'), e('F', 'cI', '0 x', 405, 190, 405, 40, 0, 'sag', { k: 0.1, ktr: ['x', '0'], et: '0,1V_x' })],
      tel: [[[185, 40], [405, 40]], [[58, 190], [405, 190]]], dug: [[185, 40], [300, 40], [185, 190], [300, 190]],
      neden: { V25: '5 A’in yeri kopuk, bağımlı kaynak yerinde. Düğüm denklemi 4 · V_x = 25 verir: 6,25 V.', I5: '25 V’un yeri tel, bağımlı kaynak yerinde. Düğüm denklemi 4 · V_x = 100 verir: 25 V.' },
    },
  };
  const bagimsiz = (d) => d.el.filter((x) => x.tip === 'V' || x.tip === 'I');
  const kad = (d, x) => (x.et ? x.et : `${say(x.d)} ${x.tip.endsWith('V') ? 'V' : d.ib}`);

  // hal: id → 'var' (çalışıyor) | 'tel' | 'kopuk'. Çözüm yoksa null.
  function cozD(d, hal) {
    const dal = [];
    d.el.forEach((x) => {
      const h = hal[x.id] || 'var';
      if (h === 'kopuk') return;
      if (h === 'tel') dal.push({ id: x.id, tip: 'V', u: x.u, d: 0 });
      else dal.push(x.tip === 'R' ? { id: x.id, tip: 'R', u: x.u, R: x.d } : { id: x.id, tip: x.tip, u: x.u, d: x.d, k: x.k, ktr: x.ktr });
    });
    const s = D.dugumCoz(dal, '0');
    if (!s || Object.values(s.V).some((v) => !isFinite(v))) return null;
    d.el.forEach((x) => (s.I[x.id] = s.I[x.id] || 0));
    const t = d.el.find((x) => x.id === d.hedef.id);
    s.ist = d.hedef.tip === 'v' ? s.V[t.u[0]] - s.V[t.u[1]] : s.I[t.id];
    return s;
  }
  const kapat = (x) => (x.tip === 'V' ? 'tel' : 'kopuk');
  const yalniz = (d, id) => Object.fromEntries(bagimsiz(d).map((x) => [x.id, x.id === id ? 'var' : kapat(x)]));
  const katki = (d, id) => cozD(d, yalniz(d, id)).ist;

  // ---------------------------------------------------------------- çizim
  function ciz(d, hal, s, o) {
    o = o || {};
    let z = d.tel.map((t) => D.tel(t)).join('');
    d.el.forEach((x) => {
      const h = hal[x.id] || 'var';
      const mx = (x.x1 + x.x2) / 2;
      const my = (x.y1 + x.y2) / 2;
      const dik = x.x1 === x.x2;
      const by = yonu(x);
      const [dx, dy] = D.VEK[by];
      if (h === 'kopuk') {
        const p = [mx - dx * 17, my - dy * 17];
        const q = [mx + dx * 17, my + dy * 17];
        z += D.tel([[x.x1, x.y1], p]) + D.tel([q, [x.x2, x.y2]]);
        z += [p, q].map((k) => `<circle class="k8-uc" cx="${k[0]}" cy="${k[1]}" r="4"/>`).join('');
      } else z += D.tel([[x.x1, x.y1], [x.x2, x.y2]], h === 'tel' ? 'k8-tel' : '');
      if (h === 'var') {
        if (x.tip === 'R') z += D.direnc(mx, my, { dik, cls: x.id === d.hedef.id ? 'k8-hedef' : '' });
        else z += D.kaynak(mx, my, x.tip, x.tip.endsWith('V') ? D.ters(by) : by, { cls: x.tip[0] === 'c' ? 'vur' : 'k8-can' });
      }
      const yz = x.tip === 'R' ? `${say(x.d)} ${d.rb}` : h === 'tel' ? 'tel' : h === 'kopuk' ? 'kopuk' : kad(d, x);
      const c = h === 'var' ? '' : 'k8-kap';
      const u = x.tip === 'R' ? 20 : 27;
      const uh = x.tip === 'R' ? 19 : 31;
      z += { sol: () => D.yazi(mx - u, my, yz, c, 'end'), sag: () => D.yazi(mx + u, my, yz, c, 'start'), ust: () => D.yazi(mx, my - uh, yz, c), alt: () => D.yazi(mx, my + uh, yz, c) }[x.yer]();
      // direnç akım okları
      if (s && x.tip === 'R' && Math.abs(s.I[x.id]) > 1e-9) {
        const y = s.I[x.id] > 0 ? by : D.ters(by);
        const uz = (dik ? Math.abs(x.y2 - x.y1) : Math.abs(x.x2 - x.x1)) / 2;
        const k = -(23 + (uz - 23) * 0.5);
        z += D.ok(mx + dx * k, my + dy * k, y, x.id === d.hedef.id ? '' : 'soluk');
      }
    });
    z += d.dug.map((p) => D.dugum(...p)).join('');
    const t = d.el.find((x) => x.id === d.hedef.id);
    const my = (t.y1 + t.y2) / 2;
    const deger = s ? `${d.ist} = ${say(s.ist, 3)} ${d.b}` : `${d.ist} = ?`;
    if (d.hedef.tip === 'v') {
      const x = t.x1 + 22;
      z += D.yazi(x, my - 38, '+', 'dv-pol') + D.yazi(x, my + 38, '−', 'dv-pol') + D.yazi(t.x1 + 16, my, d.ist, 'dv-vur', 'start');
    } else z += D.yazi(t.x1 + 16, t.y1 + 24, d.ist + ' ↓', 'dv-vur', 'start');
    return D.svg(d.w, d.h, z, `${o.ad || d.ad}: ${deger.replace('_', ' ')}`);
  }
  // sıfırın iki yanına uzanan çubuk; mak: ölçek
  const cubuk = (ad, v, mak, birim, cls, soluk) => {
    const w = Math.min(50, (50 * Math.abs(v)) / mak);
    return `<div class="k8-cs${soluk ? ' soluk' : ''}"><span>${ad}</span><div class="k8-ct"><i class="${cls}" style="width:${w.toFixed(2)}%;left:${(v < 0 ? 50 - w : 50).toFixed(2)}%"></i></div><b>${v > 0 && cls !== 'top' ? '+' : ''}${say(v, 3)} ${birim}</b></div>`;
  };

  // ================================================================ 1) ölçekleme: her kaynak kendi katkısını oynatır
  ekle('olcekle', function (host) {
    const c = kart(host, 'Kaynak değerlerini değiştir, katkıları izle', 'k8');
    const g = kutu(c, 'div', 'k1-iki');
    const sol = sahne(g);
    const sag = canli();
    g.append(sag);
    const cub = kutu(c, 'div', 'k1-cub');
    const kay = kutu(c, 'div', 'k1-kaylar');
    let Vs = 6;
    let Is = 3;
    let son = '';
    const kv = kaydir(kay, 'Gerilim kaynağı', { min: -12, max: 12, step: 3, val: Vs, yaz: (v) => say(v) + ' V' }, (v) => ((Vs = v), (son = 'V'), yaz()));
    const ki = kaydir(kay, 'Akım kaynağı', { min: -3, max: 6, step: 0.75, val: Is, yaz: (v) => say(v) + ' A' }, (v) => ((Is = v), (son = 'I'), yaz()));
    const r = satir(c);
    const kur = (v, i, k) => () => {
      Vs = v;
      Is = i;
      son = k;
      kv.set(v);
      ki.set(i);
      yaz();
    };
    dugme(r, '6 V’u iki katına çıkar', kur(12, 3, 'V'));
    dugme(r, '6 V’u ters çevir', kur(-6, 3, 'V'));
    dugme(r, '3 A’i kapat', kur(6, 0, 'I'));
    dugme(r, 'Başa dön', kur(6, 3, ''));
    function yaz() {
      const d = { ...DEV['8.1'], ist: 'v' };
      d.el = d.el.map((x) => (x.id === 'V6' ? { ...x, d: Vs } : x.id === 'I3' ? { ...x, d: Is } : x));
      const hal = {};
      if (!Vs) hal.V6 = 'tel';
      if (!Is) hal.I3 = 'kopuk';
      const s = cozD(d, hal);
      const a = Vs / 3;
      const b = (8 * Is) / 3;
      sol.innerHTML = ciz(d, hal, s, { ad: 'Soru 8.1 devresi' });
      cub.innerHTML = cubuk('Gerilim kaynağının katkısı', a, 20, 'V', 'k1r') + cubuk('Akım kaynağının katkısı', b, 20, 'V', 'k2r') + cubuk('<b>Toplam v</b>', a + b, 20, 'V', 'top');
      const ne = { V: 'Yalnız gerilim kaynağını oynattın. Akım kaynağının katkısı <b>hiç değişmedi</b>.', I: 'Yalnız akım kaynağını oynattın. Gerilim kaynağının katkısı <b>hiç değişmedi</b>.', '': 'Bir kaydırıcıyı oynat. Yalnız o kaynağın çubuğu kımıldayacak.' }[son];
      const ek = [];
      if (!Vs) ek.push('Gerilim kaynağı 0 V: düz bir tel gibi davranıyor. Kapatmak budur.');
      if (!Is) ek.push('Akım kaynağı 0 A: kopuk bir uç gibi davranıyor. Kapatmak budur.');
      if (Vs < 0) ek.push('Gerilim eksi: kaynak ters bağlı demektir. Katkısı da eksi.');
      if (Is < 0) ek.push('Akım eksi: ok aslında aşağı bakıyor. Katkısı da eksi.');
      sag.innerHTML =
        `<p class="k1-h">v = <span class="k8-nw">(1/3) · ${par(Vs)}</span> + <span class="k8-nw">(8/3) · ${par(Is)}</span></p><p class="k1-h k8-buy">v = ${say(a)} + ${par(b)} = <b>${say(a + b)} V</b></p>` +
        `<p>${ne}</p><p>1/3 ve 8/3 dirençlerden gelir. Kaynakları değiştirsen de aynı kalırlar.</p>` + ek.map((t) => `<p class="k1-not">${t}</p>`).join('');
    }
    yaz();
  });

  // ================================================================ 2) alt devreyi kendin kur
  ekle('altDevreKur', function (host) {
    const c = kart(host, 'Alt devreyi kendin kur', 'k8');
    const GOREV = [['8.1', 'I3'], ['8.1', 'V6'], ['8.10', 'V25'], ['8.10', 'I5'], ['8.9', 'V12'], ['8.9', 'I2'], ['8.7', 'V24']];
    let n = 0;
    let sec = {};
    const bas = kutu(c, 'div', 'k1-bas');
    const gorev = kutu(bas, 'div', 'k8-gorev');
    const puan = kutu(bas, 'div', 'k1-puan');
    const g = kutu(c, 'div', 'k1-iki');
    const sol = sahne(g);
    const sag = canli();
    const sagK = kutu(g, 'div', '');
    const sat = kutu(sagK, 'div', 'k8-secler');
    sagK.append(sag);
    const r = satir(c);
    dugme(r, 'Kontrol et', () => bak(), 'primary');
    dugme(r, 'Doğrusunu göster', () => {
      const [d, akt] = al();
      d.el.filter((x) => x.tip !== 'R' && x.id !== akt).forEach((x) => (sec[x.id] = dogru(x)));
      kur();
      bak();
    });
    dugme(r, 'Sıradaki', () => {
      n = (n + 1) % GOREV.length;
      sec = {};
      kur();
      bos();
    });
    const al = () => [DEV[GOREV[n][0]], GOREV[n][1]];
    const dogru = (x) => (x.tip === 'V' ? 'tel' : x.tip === 'I' ? 'kopuk' : 'var');
    const bos = () => (sag.innerHTML = '<p>Her kaynak için bir seçim yap, sonra <b>Kontrol et</b>.</p>');
    function kur() {
      const [d, akt] = al();
      const A = d.el.find((x) => x.id === akt);
      gorev.innerHTML = `${V.esc(d.ad)}: yalnız <b>${M(kad(d, A))}</b> çalışsın. Öbür kaynaklara ne yaparsın?`;
      puan.textContent = `Görev ${n + 1} / ${GOREV.length}`;
      sat.innerHTML = '';
      d.el
        .filter((x) => x.tip !== 'R' && x.id !== akt)
        .forEach((x) => {
          const l = kutu(sat, 'div', 'k8-sec');
          l.append(el('span', '', `${M(kad(d, x))} <small>${{ V: 'gerilim kaynağı', I: 'akım kaynağı', cI: 'bağımlı akım kaynağı' }[x.tip]}</small>`));
          secim(l, kad(d, x) + ' için seçim', [['var', 'Kalsın'], ['tel', 'Tel koy'], ['kopuk', 'Kopar']], sec[x.id] || '', (k) => {
            sec[x.id] = k;
            goster();
            bos();
          });
        });
      goster();
    }
    function goster() {
      const [d] = al();
      sol.innerHTML = ciz(d, sec, cozD(d, sec));
    }
    function neden(d, x) {
      const s = sec[x.id];
      const ad = `<b>${M(kad(d, x))}</b>`;
      if (x.tip === 'cI') return s === 'var' ? `${ad} kaldı. Doğru: değeri devrenin kendi tepkisidir, bağımlı kaynak kapatılmaz.` : `${ad} bağımlı kaynak. Kapatırsan devrenin yapısı değişir, başka bir devre çözersin. Kalmalı.`;
      if (s === 'var') return `${ad} hâlâ çalışıyor. Bu bir bağımsız kaynak, katkıları ayırmak için kapatılmalı.`;
      if (x.tip === 'V') return s === 'tel' ? `${ad} yerine tel. Doğru: 0 V demek, uçlar arasında gerilim yok demektir.` : `${ad} yerini boş bıraktın. O koldan artık akım geçemez. Oysa 0 V’luk kaynaktan akım geçebilir. Tel koy.`;
      return s === 'kopuk' ? `${ad} yeri kopuk. Doğru: 0 A demek, o koldan akım geçmiyor demektir.` : `${ad} yerine tel çektin. Tel akıma yeni bir yol açar. Oysa 0 A’lik kaynaktan hiç akım geçmez. Kopar.`;
    }
    function bak() {
      const [d, akt] = al();
      const L = d.el.filter((x) => x.tip !== 'R' && x.id !== akt);
      const eksik = L.filter((x) => !sec[x.id]);
      if (eksik.length) {
        sag.innerHTML = `<p class="k1-not">Önce şunlar için de seçim yap: ${eksik.map((x) => M(kad(d, x))).join(', ')}.</p>`;
        return;
      }
      const tam = L.every((x) => sec[x.id] === dogru(x));
      const s = cozD(d, sec);
      const k = katki(d, akt);
      sag.innerHTML =
        `<p class="k1-hukum ${tam ? 'ak' : 'pa'}">${tam ? 'Alt devre doğru' : 'Alt devre yanlış'}</p><ul class="k8-ned">${L.map((x) => `<li class="${sec[x.id] === dogru(x) ? 'd' : 'y'}">${neden(d, x)}</li>`).join('')}</ul>` +
        (tam
          ? `<p class="k1-h">Katkı: ${M(d.ist)} = <b>${say(k, 3)} ${d.b}</b></p><p>${M(d.neden[akt])}</p>`
          : `<p class="k1-h">Senin devrende ${M(d.ist)} ${s ? `= ${say(s.ist, 3)} ${d.b}` : 'hesaplanamıyor'}. Doğru katkı ${say(k, 3)} ${d.b}.</p>${s && Math.abs(s.ist - k) < 1e-9 ? '<p class="k1-not">Bu devrede sayı rastlantıyla aynı çıktı. Başka bir devrede çıkmaz.</p>' : ''}`);
    }
    kur();
    bos();
  });

  // ================================================================ 3) işaret antrenmanı
  ekle('isaretDene', function (host) {
    const c = kart(host, 'Katkının işareti artı mı, eksi mi?', 'k8');
    c.tabIndex = 0;
    const bas = kutu(c, 'div', 'k1-bas');
    bas.append(el('div', 'k8-gorev', 'Bu alt devrede katkının işareti ne?'));
    const puan = kutu(bas, 'div', 'k1-puan');
    const g = kutu(c, 'div', 'k1-iki');
    const sol = sahne(g);
    const sag = canli();
    g.append(sag);
    const r = satir(c);
    const bA = dugme(r, 'Artı (+)', () => cevap(1));
    const bE = dugme(r, 'Eksi (−)', () => cevap(-1));
    const bS = dugme(r, 'Yeni soru', () => yeni(), 'primary');
    const rnd = (a) => a[Math.floor(Math.random() * a.length)];
    let q;
    let bitti;
    let top = 0;
    let dgr = 0;
    function yeni() {
      const R1 = rnd([1, 2, 3, 4]);
      const R2 = rnd([2, 3, 4, 5]);
      const I = rnd([1, 2, 3]);
      q = { tur: rnd(['V', 'I']), ust: rnd([1, -1]), ref: rnd([1, -1]), ist: rnd(['v', 'i']), R1, R2, I, kay: 0 };
      q.kay = q.tur === 'V' ? I * (R1 + R2) : I;
      // ust=1: akım sağdaki dirençten aşağı iner. ref=1: + üstte ya da ok aşağı.
      q.isr = q.ust * q.ref;
      bitti = false;
      bA.disabled = bE.disabled = false;
      bS.disabled = true;
      cizS();
      sag.innerHTML = `<p>Öbür kaynaklar kapatılmış, yalnız biri çalışıyor.</p><p>Önce akımı kaynaktan yürüt: ${q.tur === 'V' ? '+ ucundan çıkar.' : 'okun yönünde akar.'} Sonra ${q.ist === 'v' ? 'dirence hangi işaretli uçtan girdiğine' : 'sorudaki okla karşılaştırıp yönüne'} bak.</p>`;
    }
    function cizS() {
      const y = q.ust > 0 ? 'yukari' : 'asagi';
      let z = D.tel([[70, 45], [330, 45], [330, 195], [70, 195], [70, 45]]);
      z += D.kaynak(70, 120, q.tur, y, { cls: 'k8-can' }) + D.yazi(43, 120, `${q.kay} ${q.tur === 'V' ? 'V' : 'A'}`, '', 'end');
      z += D.direnc(200, 45) + D.yazi(200, 22, `${q.R1} Ω`) + D.direnc(330, 120, { dik: 1, cls: 'k8-hedef' }) + D.yazi(308, 120, `${q.R2} Ω`, '', 'end');
      if (q.ist === 'v') z += D.yazi(356, 82, q.ref > 0 ? '+' : '−', 'dv-pol') + D.yazi(356, 158, q.ref > 0 ? '−' : '+', 'dv-pol') + D.yazi(350, 120, 'V_o', 'dv-vur', 'start');
      else z += `<path class="k8-ref" d="M366,${q.ref > 0 ? 92 : 148} V${q.ref > 0 ? 140 : 100}"/>` + D.ok(366, q.ref > 0 ? 146 : 94, q.ref > 0 ? 'asagi' : 'yukari', 'k8-refok') + D.yazi(378, 120, 'I_o', 'dv-vur', 'start');
      if (bitti) {
        const n = [[70, 195], [70, 45], [330, 45], [330, 195], [70, 195]];
        z = D.tel(n) + D.yuk(q.ust > 0 ? n : n.slice().reverse(), 22) + z.slice(z.indexOf('<g'));
        z += D.ok(330, 170, q.ust > 0 ? 'asagi' : 'yukari') + D.ok(262, 45, q.ust > 0 ? 'sag' : 'sol') + D.yazi(262, 68, `${q.I} A`, 'dv-akim');
      }
      sol.innerHTML = D.svg(410, 225, z, 'Tek kaynaklı alt devre');
    }
    function cevap(k) {
      if (bitti) return;
      bitti = true;
      top++;
      const d = k === q.isr;
      if (d) dgr++;
      cizS();
      const asagi = q.ust > 0;
      const deger = q.isr * q.I * (q.ist === 'v' ? q.R2 : 1);
      sag.innerHTML =
        `<p class="k1-hukum ${d ? 'ak' : 'pa'}">${d ? 'Doğru' : 'Yanlış'}: işaret ${q.isr > 0 ? 'artı' : 'eksi'}</p>` +
        `<p>Akım kaynağın ${asagi ? 'üst' : 'alt'} ucundan çıkıyor ve ${q.R2} Ω’dan <b>${asagi ? 'aşağı' : 'yukarı'}</b> akıyor. ` +
        (q.ist === 'v' ? `Yani dirence ${asagi ? 'üstteki' : 'alttaki'} uçtan, <b>${q.isr > 0 ? '+' : '−'}</b> işaretli uçtan giriyor.</p>` : `${M('I_o')} oku ${q.ref > 0 ? 'aşağı' : 'yukarı'} bakıyor: yönler <b>${q.isr > 0 ? 'aynı' : 'ters'}</b>.</p>`) +
        `<p class="k1-h">Katkı = ${q.isr > 0 ? '+' : '−'}${q.I}${q.ist === 'v' ? ` · ${q.R2}` : ''} = <b>${say(deger)} ${q.ist === 'v' ? 'V' : 'A'}</b></p>`;
      puan.textContent = `Doğru: ${dgr} / ${top}`;
      bA.disabled = bE.disabled = true;
      bS.disabled = false;
      if (r.contains(document.activeElement)) bS.focus();
    }
    c.addEventListener('keydown', (ev) => {
      if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.target !== c) return;
      if (ev.key === '+') cevap(1);
      else if (ev.key === '-') cevap(-1);
      else if (ev.key === 'Enter' && bitti) yeni();
      else return;
      ev.preventDefault();
    });
    yeni();
  });

  // ================================================================ 4) kaynakları aç, kapat, topla
  ekle('katkiTopla', function (host) {
    const c = kart(host, 'Kaynakları kapat, katkıları topla', 'k8');
    let ad = '8.7';
    let ac = {};
    secim(c, 'Devre seç', Object.keys(DEV).map((k) => [k, DEV[k].ad]), ad, (k) => {
      ad = k;
      bas();
    });
    const sw = kutu(c, 'div', 'k8-sw');
    sw.setAttribute('role', 'group');
    sw.setAttribute('aria-label', 'Çalışan kaynaklar');
    const g = kutu(c, 'div', 'k1-iki');
    const sol = sahne(g);
    const sag = canli();
    g.append(sag);
    const cub = kutu(c, 'div', 'k1-cub');
    const r = satir(c);
    dugme(r, 'Sıradaki alt devre', () => {
      const L = bagimsiz(DEV[ad]).map((x) => x.id);
      const a = L.filter((i) => ac[i]);
      const i = a.length === 1 ? L.indexOf(a[0]) + 1 : 0;
      L.forEach((k, j) => (ac[k] = i >= L.length || j === i));
      yaz();
    }, 'primary');
    dugme(r, 'Hepsi çalışsın', () => (bagimsiz(DEV[ad]).forEach((x) => (ac[x.id] = true)), yaz()));
    dugme(r, 'Hepsini kapat', () => (bagimsiz(DEV[ad]).forEach((x) => (ac[x.id] = false)), yaz()));
    function bas() {
      ac = {};
      sw.innerHTML = '';
      const d = DEV[ad];
      bagimsiz(d).forEach((x) => {
        ac[x.id] = true;
        const b = kutu(sw, 'button', 'k8-ac');
        b.type = 'button';
        b.dataset.id = x.id;
        b.onclick = () => {
          ac[x.id] = !ac[x.id];
          yaz();
        };
      });
      yaz();
    }
    function yaz() {
      const d = DEV[ad];
      const L = bagimsiz(d);
      const hal = Object.fromEntries(L.map((x) => [x.id, ac[x.id] ? 'var' : kapat(x)]));
      const s = cozD(d, hal);
      sw.querySelectorAll('button').forEach((b) => {
        const x = L.find((y) => y.id === b.dataset.id);
        b.setAttribute('aria-pressed', ac[x.id]);
        b.innerHTML = `<b>${kad(d, x)}</b><small>${ac[x.id] ? 'çalışıyor' : x.tip === 'V' ? 'kapalı: tel' : 'kapalı: kopuk'}</small>`;
      });
      sol.innerHTML = ciz(d, hal, s);
      const K = L.map((x) => [x, katki(d, x.id)]);
      const mak = Math.max(...K.map((k) => Math.abs(k[1])), Math.abs(K.reduce((t, k) => t + k[1], 0))) * 1.05;
      cub.innerHTML = K.map(([x, k]) => cubuk(kad(d, x), k, mak, d.b, 'k1r', !ac[x.id])).join('') + cubuk(`<b>${M(d.ist)}, çalışanların toplamı</b>`, s.ist, mak, d.b, 'top');
      const a = K.filter(([x]) => ac[x.id]);
      const kap = L.filter((x) => !ac[x.id]);
      const kapY = kap.map((x) => `<b>${kad(d, x)}</b> yerine ${x.tip === 'V' ? 'tel' : 'kopuk uç'}`).join(', ');
      const bag = d.el.some((x) => x.tip === 'cI') ? `<p class="k1-not">Baklava biçimindeki bağımlı kaynak için düğme yok, çünkü hiç kapatılmaz. Şu an değeri 0,1 · ${par(s.ist, 3)} = ${say(0.1 * s.ist, 3)} A.</p>` : '';
      let t;
      const topla = a.map(([, k], i) => (i ? ' + ' + par(k, 3) : say(k, 3))).join('');
      if (!a.length) t = `<p>Hiçbir bağımsız kaynak çalışmıyor. Devrede her akım ve gerilim <b>sıfır</b>.</p>${bag ? '<p>Bağımlı kaynak da 0: onu harekete geçiren bir şey kalmadı.</p>' : ''}`;
      else if (a.length === 1) t = `<p>Yalnız <b>${kad(d, a[0][0])}</b> çalışıyor. ${kapY}.</p><p>${M(d.neden[a[0][0].id])}</p><p class="k1-h k8-buy">Katkı: <b>${say(a[0][1], 3)} ${d.b}</b></p>`;
      else
        t =
          (kap.length ? `<p>${a.length} kaynak birlikte çalışıyor. ${kapY}.</p>` : '<p>Bütün kaynaklar çalışıyor, bu <b>gerçek devre</b>.</p>') +
          `<p class="k1-h k8-buy">${M(d.ist)} = ${topla} = <b>${say(s.ist, 3)} ${d.b}</b></p><p>Devreyi bir kerede çözünce de aynı sayı çıkıyor. ${kap.length ? 'Kaynakları grupla çalıştırmak da serbesttir.' : 'Şimdi kaynakları tek tek kapat.'}</p>`;
      sag.innerHTML = t + (a.length ? bag : '');
    }
    bas();
  });

  // ================================================================ 5) güç neden toplanmaz: alan
  ekle('gucAlan', function (host) {
    const c = kart(host, 'Güç neden toplanmaz?', 'k8');
    const g = kutu(c, 'div', 'k1-iki');
    const sol = sahne(g);
    const sag = canli();
    g.append(sag);
    const cub = kutu(c, 'div', 'k1-cub');
    const kay = kutu(c, 'div', 'k1-kaylar');
    let a = 8;
    let b = 2;
    const R = 4;
    const ka = kaydir(kay, 'Birinci katkı', { min: 0, max: 10, val: a, yaz: (v) => say(v) + ' V' }, (v) => ((a = v), yaz()));
    const kb = kaydir(kay, 'İkinci katkı', { min: -10, max: 10, val: b, yaz: (v) => say(v) + ' V' }, (v) => ((b = v), yaz()));
    const r = satir(c);
    const kur = (x, y) => () => {
      a = x;
      b = y;
      ka.set(x);
      kb.set(y);
      yaz();
    };
    dugme(r, 'Soru 8.1: 8 V ve 2 V', kur(8, 2));
    dugme(r, 'Eşit katkılar: 5 V ve 5 V', kur(5, 5));
    dugme(r, 'Zıt katkılar: 8 V ve −8 V', kur(8, -8));
    function yaz() {
      const t = a + b;
      const pa = (a * a) / R;
      const pb = (b * b) / R;
      const p = (t * t) / R;
      const cap = (2 * a * b) / R;
      const u = b >= 0 ? Math.min(20, 200 / Math.max(t, 1)) : 11; // kare hep okunur boyda kalsın
      const x0 = 92;
      const y0 = 22;
      const kare = (x, y, w, h, cls, ad) => (w > 0 && h > 0 ? `<rect class="${cls}" x="${x}" y="${y}" width="${w}" height="${h}"/>${ad && w > 30 && h > 17 ? D.yazi(x + w / 2, y + h / 2, ad, 'dv-k k8-ic') : ''}` : '');
      let z = '';
      if (b >= 0) {
        const A = a * u;
        const B = b * u;
        z += kare(x0, y0, A, A, 'k8-a', say(pa) + ' W') + kare(x0 + A, y0 + A, B, B, 'k8-b', say(pb) + ' W');
        z += kare(x0 + A, y0, B, A, 'k8-c', say(cap / 2) + ' W') + kare(x0, y0 + A, A, B, 'k8-c', say(cap / 2) + ' W');
        if (a) z += D.yazi(x0 + A / 2, y0 - 12, `${say(a)} V`, 'dv-k');
        if (b) z += D.yazi(x0 + A + B / 2, y0 - 12, `${say(b)} V`, 'dv-k');
        if (a) z += D.yazi(x0 - 8, y0 + A / 2, `${say(a)} V`, 'dv-k', 'end');
        if (b) z += D.yazi(x0 - 8, y0 + A + B / 2, `${say(b)} V`, 'dv-k', 'end');
        z += D.yazi(190, y0 + Math.max(t, 2) * u + 22, t ? `Bütün kare: kenar ${say(t)} V, güç ${say(p)} W` : 'Katkı yok, güç 0');
      } else {
        const A = a * u;
        const B = -b * u;
        const T = Math.abs(t) * u;
        const bx = x0 - 62 + A + 26;
        const yy = y0 + 110;
        z += kare(x0 - 62, yy - A, A, A, 'k8-a', say(pa) + ' W') + kare(bx, yy - B, B, B, 'k8-b', say(pb) + ' W');
        const tx = bx + B + 26;
        z += T ? kare(tx, yy - T, T, T, 'k8-t', say(p) + ' W') : D.yazi(tx + 6, yy - 10, '0 W', 'dv-k', 'start');
        if (a) z += D.yazi(x0 - 62 + A / 2, yy + 14, `${say(a)} V`, 'dv-k');
        z += D.yazi(bx + B / 2, yy + 14, `${say(b)} V`, 'dv-k');
        z += D.yazi(tx + Math.max(T / 2, 14), yy + 14, `${say(t)} V`, 'dv-k');
        z += D.yazi(190, yy + 40, 'Sırayla: birinci, ikinci, gerçek');
      }
      sol.innerHTML = D.svg(380, 260, `<g class="k8-alan">${z}</g>`, `Katkılar ${say(a)} ve ${say(b)} volt. Güçlerin toplamı ${say(pa + pb)} watt, gerçek güç ${say(p)} watt.`);
      const mak = Math.max(pa + pb, p, 1);
      const cs = (ad, iç, d) => `<div class="k1-cs k8-gc"><span>${ad}</span><div class="k1-ct">${iç}</div><b>${say(d)} W</b></div>`;
      const w = (x) => (100 * x) / mak;
      cub.innerHTML = cs('Yanlış: güçleri topla', `<i class="k8-a" style="width:${w(pa)}%"></i><i class="k8-b" style="width:${w(pb)}%"></i>`, pa + pb) + cs('Doğru: önce gerilimi topla', `<i class="k8-t" style="width:${w(p)}%"></i>`, p);
      const f = p - pa - pb;
      sag.innerHTML =
        `<p class="k1-h">Yanlış yol: ${say(a)}²/4 + ${par(b)}²/4 = ${say(pa)} + ${say(pb)} = <b>${say(pa + pb)} W</b></p><p class="k1-h">Doğru yol: (${say(a)} + ${par(b)})²/4 = ${par(t)}²/4 = <b>${say(p)} W</b></p>` +
        (Math.abs(f) < 1e-9
          ? '<p class="k1-not">Katkılardan biri 0 olduğu için iki yol aynı çıktı. İki katkı da varsa asla aynı çıkmaz.</p>'
          : `<p>Fark: ${say(f)} W. Tam çapraz terim kadar: 2 · ${say(a)} · ${par(b)} / 4 = ${say(cap)} W.</p>` +
            (b > 0 ? '<p>Büyük karenin içinde iki küçük kareden başka <b>iki dikdörtgen</b> daha var. Güçleri toplayan, onları unutur ve az bulur.</p>' : `<p>Katkılar ters işaretli, birbirini götürüyor. Güçleri toplayan bunu görmez ve <b>fazla</b> bulur.${t === 0 ? ' Burada gerçek gerilim 0, direnç hiç güç çekmiyor.' : ''}</p>`)) +
        '<p class="k1-kck">Direnç 4 Ω. Kenar uzunluğu gerilimi, alan gücü gösterir.</p>';
    }
    yaz();
  });

  V.konu08 = { DEV, cozD, katki, bagimsiz };
})();

/* Konu 9 arayüzleri: thevKarsilastir, thevAdim, thevAntrenman, kesitYurut, testKaynagi */
(function () {
  'use strict';
  const V = window.BZV;
  const D = V.D;
  const el = V.el;
  const { say, kart, kaydir, secim, dugme, canli } = D;
  const M = (s) => D.html(s); // "V_oc" → italik V, alt simge oc
  const kutu = (c, etiket, cls) => {
    const e = el(etiket, cls);
    c.append(e);
    return e;
  };
  const sahne = (c) => kutu(c, 'div', 'viz-stage k1-sahne k9-sahne');
  const satir = (c) => kutu(c, 'div', 'viz-row k1-sat');
  const p = (h, cls) => `<p${cls ? ` class="${cls}"` : ''}>${h}</p>`;

  // ================================================================ devre modeli
  // e(id, tip, uçlar, x1,y1, x2,y2, değer, etiket yeri, ek): eleman kolun ortasında. V'de ilk uç +, I'da ok ilk uçtan ikinciye.
  // Yük kolu 'RL' a ucundan b ucuna iner; sökülünce yerinde iki açık uç kalır.
  const e = (id, tip, u, x1, y1, x2, y2, d, yer, ek) => ({ id, tip, u: u.split(' '), x1, y1, x2, y2, d, yer, ...ek });
  const yonu = (d) => (d.x1 === d.x2 ? (d.y2 > d.y1 ? 'asagi' : 'yukari') : d.x2 > d.x1 ? 'sag' : 'sol');
  const tek = (r1, r2, i, v, rl) => ({
    rb: 'kΩ', ib: 'mA', w: 450, h: 245,
    el: [e('R1', 'R', 'p 0', 60, 45, 60, 200, r1, 'sag'), e('R2', 'R', 'p x', 60, 45, 200, 45, r2, 'ust'), e('I', 'I', '0 x', 200, 200, 200, 45, i, 'sag'), e('V', 'V', 'a x', 375, 45, 200, 45, v, 'ust'), e('RL', 'R', 'a 0', 375, 45, 375, 200, rl, 'sol')],
    tel: [[[60, 200], [375, 200]]], dug: [[200, 45], [200, 200]],
  });
  const katli = (v, i, rl_, ru, ra, ry) => ({
    rb: 'kΩ', ib: 'mA', w: 430, h: 285,
    el: [e('V', 'V', 'a l', 70, 40, 70, 140, v, 'sol'), e('I', 'I', '0 l', 70, 240, 70, 140, i, 'sol'), e('Ro', 'R', 'l m', 70, 140, 205, 140, rl_, 'ust'), e('Ru', 'R', 'a m', 205, 40, 205, 140, ru, 'sag'), e('Ra', 'R', 'm 0', 205, 140, 205, 240, ra, 'sag'), e('RL', 'R', 'a 0', 355, 40, 355, 240, ry, 'sol')],
    tel: [[[70, 40], [355, 40]], [[70, 240], [355, 240]]], dug: [[205, 40], [205, 140], [205, 240], [70, 140]],
  });
  const DEV = {
    ornek: {
      ad: 'Örnek', rb: 'kΩ', ib: 'mA', w: 400, h: 245, rl: 6, mak: 20,
      el: [e('V', 'V', 's 0', 60, 45, 60, 200, 12, 'sol'), e('R3', 'R', 's a', 60, 45, 195, 45, 3, 'ust'), e('R6', 'R', 'a 0', 195, 45, 195, 200, 6, 'sol'), e('RL', 'R', 'a 0', 325, 45, 325, 200, 6, 'sol')],
      tel: [[[195, 45], [325, 45]], [[60, 200], [325, 200]]], dug: [[195, 45], [195, 200]],
    },
    9.1: {
      ad: 'Soru 9.1', ...tek(1, 2, 2, 3, 6), rl: 6, mak: 20,
      voc: ['Sağ uç açık. 2 mA’in tamamı soldaki seri koldan geçer: 2 · (2 + 1) = 6 V.', '3 V kaynağına − ucundan girip + ucundan çıkıyoruz, ekle: V_oc = 6 + 3 = 9 V.'],
      rth: ['a’dan gir: tel, 2 kΩ, 1 kΩ, b. Tek yol var, dirençler seri.', 'R_th = 2 + 1 = 3 kΩ.'],
      vh: [[6, '3 V kaynağını atladın. İçinden akım geçmese de gerilimi 3 V’tur.'], [3, '3 V’u ya yalnız yazdın ya da 6 V’tan çıkardın. Kaynağa − ucundan giriliyor, gerilim yükseliyor.']],
      rh: [[2, '1 kΩ’u unuttun. a’dan b’ye giden yol ondan da geçiyor.'], [9, 'Yük sökük olmalı. 6 kΩ’u da katmışsın.'], [2 / 3, 'Dirençler paralel değil. Akımın önünde tek yol var.']],
    },
    'İ9.1': {
      ad: 'İkiz 9.1', ...tek(3, 1, 4, 8, 4), rl: 4, mak: 20,
      voc: ['4 mA’in tamamı soldan döner: 4 · (1 + 3) = 16 V.', '8 V’a − ucundan girilir: V_oc = 16 + 8 = 24 V.'],
      rth: ['4 mA kopuk, 8 V tel. Tek yol: 1 kΩ ve 3 kΩ seri.', 'R_th = 1 + 3 = 4 kΩ.'],
      vh: [[16, '8 V kaynağını atladın.'], [8, '8 V’u ya yalnız yazdın ya da çıkardın. İşareti artı.']],
      rh: [[8, 'Yükü de katmışsın. Yük sökük olmalı.'], [0.75, 'Dirençler seri, paralel değil.'], [1, '3 kΩ’u unuttun.']],
    },
    9.2: {
      ad: 'Soru 9.2', rb: 'Ω', ib: 'A', w: 460, h: 245, rl: 6, mak: 40,
      el: [e('V', 'V', 's 0', 60, 45, 60, 200, 32, 'sol'), e('R4', 'R', 's m', 60, 45, 170, 45, 4, 'ust'), e('R12', 'R', 'm 0', 170, 45, 170, 200, 12, 'sag'), e('I', 'I', '0 m', 270, 200, 270, 45, 2, 'sag'), e('R1', 'R', 'm a', 270, 45, 385, 45, 1, 'ust'), e('RL', 'R', 'a 0', 385, 45, 385, 200, 6, 'sol')],
      tel: [[[170, 45], [270, 45]], [[60, 200], [385, 200]]], dug: [[170, 45], [170, 200], [270, 45], [270, 200]],
      voc: ['1 Ω açık uca gidiyor: akımı 0, düşümü 0. V_oc, orta düğümün gerilimidir.', '(32 − V)/4 + 2 = V/12 → 96 − 3V + 24 = V → V = 120/4.', 'V_oc = 30 V.'],
      rth: ['a’dan gir: 1 Ω’dan geçmek zorunlu, seri.', 'Sonra iki yol: 4 Ω (ve tel) ya da 12 Ω. Paralel: 4 · 12/16 = 3 Ω.', 'R_th = 1 + 3 = 4 Ω.'],
      vh: [[24, '2 A’in katkısını unuttun: 2 · 3 = 6 V daha var.'], [32, 'V_oc ararken alışkanlıkla kaynak gerilimini yazma. 4 Ω’dan akım geçiyor.'], [18, '2 A’in yönü ters alınmış. Ok yukarı, katkısı artı.']],
      rh: [[3, '1 Ω’u unuttun. V_oc’ye girmez ama R_th’ye girer.'], [17, 'Üç direnci de seri saydın. 4 Ω ile 12 Ω’un yolları ayrılıyor.'], [13, '32 V’un yerini boş bırakmışsın, 4 Ω boşta kalmış. Yerine tel konur.']],
    },
    9.3: {
      ad: 'Soru 9.3', rb: 'kΩ', ib: 'mA', w: 470, h: 245, rl: 8, mak: 20,
      el: [e('V', 'V', 's 0', 60, 45, 60, 200, 12, 'sol'), e('R3', 'R', 's x', 60, 45, 160, 45, 3, 'ust'), e('R6', 'R', 'x 0', 160, 45, 160, 200, 6, 'sag'), e('R2', 'R', 'x y', 160, 45, 275, 45, 2, 'ust'), e('I', 'I', '0 y', 275, 200, 275, 45, 2, 'sag'), e('R4', 'R', 'y a', 275, 45, 395, 45, 4, 'ust'), e('RL', 'R', 'a 0', 395, 45, 395, 200, 8, 'sol')],
      tel: [[[60, 200], [395, 200]]], dug: [[160, 45], [160, 200], [275, 45], [275, 200]],
      voc: ['4 kΩ boşta. 2 mA’in tamamı sola, 2 kΩ’dan geçer.', 'Sol düğüm: (12 − V)/3 + 2 = V/6 → V = 36/3 = 12 V.', 'V_oc = 12 + 2 · 2 = 16 V.'],
      rth: ['12 V tel, 2 mA kopuk. 3 kΩ ile 6 kΩ paralel: 2 kΩ.', '2 kΩ ve 4 kΩ, a’ya giden tek yolda: seri.', 'R_th = 2 + 2 + 4 = 8 kΩ.'],
      vh: [[8, '2 mA’in katkısını unuttun. Bu, 1. kesitin gerilimi.'], [12, 'Bu sol düğümün gerilimi. 2 kΩ üzerinde 2 · 2 = 4 V daha var.'], [24, 'Açık uçtaki 4 kΩ’u hesaba katma, akımı 0.']],
      rh: [[4, 'Uçtaki 4 kΩ’u unuttun. R_th’ye girer.'], [15, 'Hepsini seri saydın. 3 kΩ ile 6 kΩ’un yolları ayrılıyor.'], [12, '12 V’un yerini boş bırakmışsın, 3 kΩ boşta kalmış.']],
    },
    9.4: {
      ad: 'Soru 9.4', ...katli(6, 2, 2, 4, 2, 6), rl: 6, mak: 20,
      voc: ['Alt göz: I_2 = 2 mA (kaynağın akımı).', 'Üst göz: −6 + 4I_1 + 2(I_1 − 2) = 0 → 6I_1 = 10 → I_1 = 5/3 mA.', 'V_oc = 4 · 5/3 + 2 · 2 = 32/3 ≈ 10,67 V.'],
      rth: ['6 V’un yeri tel: 4 kΩ ile yatay 2 kΩ aynı iki düğümün arasında, paralel. 8/6 = 4/3 kΩ.', 'Alttaki 2 kΩ seri: R_th = 4/3 + 2 = 10/3 ≈ 3,33 kΩ.'],
      vh: [[4, 'Yalnız alttaki 2 kΩ’un gerilimi. Üstteki 4 kΩ’u da ekle.'], [20 / 3, 'Yalnız 4 kΩ’un gerilimi. Alttaki 2 kΩ’un 4 V’u eksik.'], [6, 'Yalnız 6 V kaynağını yazdın. V_oc, sağ koldaki iki gerilimin toplamıdır.']],
      rh: [[8, 'Hepsini seri saydın. 6 V’un yerine tel koyunca iki direnç paralel olur.'], [6, '6 V’un yerini boş bırakmışsın. Yatay 2 kΩ boşta kalmış.'], [4 / 3, 'Alttaki 2 kΩ’u unuttun.']],
    },
    'İ9.4': {
      ad: 'İkiz 9.4', ...katli(12, 3, 3, 6, 4, 6), rl: 6, mak: 20,
      voc: ['Alt göz: I_2 = 3 mA.', 'Üst göz: −12 + 6I_1 + 3(I_1 − 3) = 0 → 9I_1 = 21 → I_1 = 7/3 mA.', 'V_oc = 6 · 7/3 + 4 · 3 = 26 V.'],
      rth: ['12 V’un yeri tel: 6 kΩ ile yatay 3 kΩ paralel, 2 kΩ.', 'Alttaki 4 kΩ seri: R_th = 2 + 4 = 6 kΩ.'],
      vh: [[12, 'Bu, ya kaynağın değeri ya da yalnız alttaki 4 kΩ’un gerilimi. İki gerilimi topla.'], [14, 'Yalnız üstteki 6 kΩ’un gerilimi. Alttaki 4 kΩ eksik.']],
      rh: [[13, 'Hepsini seri saydın.'], [10, '12 V’un yerini boş bırakmışsın.'], [2, 'Alttaki 4 kΩ’u unuttun.']],
    },
    9.5: {
      ad: 'Soru 9.5 (ödev)', rb: 'kΩ', ib: 'mA', w: 490, h: 310, rl: 1, mak: 20,
      el: [e('I8', 'I', '0 A', 65, 265, 65, 110, 8, 'sol'), e('R3', 'R', 'A 0', 135, 110, 135, 265, 3, 'sag'), e('Ry', 'R', 'A B', 135, 110, 245, 110, 6, 'ust'), e('Ro', 'R', 'B n', 245, 110, 245, 180, 6, 'sag'), e('V', 'V', 'n 0', 245, 180, 245, 265, 12, 'sag'), e('R2', 'R', 'B a', 245, 110, 350, 110, 2, 'ust'), e('I2', 'I', 'A a', 135, 40, 350, 40, 2, 'alt'), e('RL', 'R', 'a 0', 415, 110, 415, 265, 1, 'sol')],
      tel: [[[65, 110], [135, 110], [135, 40]], [[350, 40], [350, 110], [415, 110]], [[65, 265], [415, 265]]], dug: [[135, 110], [135, 265], [245, 110], [245, 265], [350, 110]],
      voc: ['Yalnız 8 mA: 8 · 3/15 = 1,6 mA, katkı 1,6 · 6 = 9,6 V.', 'Yalnız 12 V: 12 · 9/15 = 7,2 V.', 'Yalnız 2 mA: 2 · 6/15 · 6 = 4,8 V, üstüne 2 kΩ’da 2 · 2 = 4 V. Katkı 8,8 V.', 'V_oc = 9,6 + 7,2 + 8,8 = 25,6 V.'],
      rth: ['Akım kaynakları kopuk, 12 V tel. Sol yol 6 + 3 = 9 kΩ, orta kol 6 kΩ, paralel: 54/15 = 3,6 kΩ.', '2 kΩ seri: R_th = 3,6 + 2 = 5,6 kΩ.'],
      vh: [[128 / 33, 'Bu V_o, yani yük takılıyken ölçülen gerilim. Defterdeki harf karışıklığı da buydu. Yük şu an sökük.'], [21.6, 'B düğümünün gerilimi. 2 mA, 2 kΩ’da 4 V daha ekler.'], [16.8, 'Üst koldaki 2 mA’in 8,8 V’luk katkısını unuttun.']],
      rh: [[3.6, '2 kΩ’u unuttun.'], [6.6, 'Yük sökük olmalı, 1 kΩ’u da katmışsın.'], [17, 'Hepsini seri saydın. B’de yol ikiye ayrılıyor.'], [11, '12 V’un yerini boş bırakmışsın, orta kol kopmuş.']],
    },
    ek1: {
      ad: 'Ek 1 (12 V ve 2Iₓ)', rb: 'kΩ', ib: 'mA', w: 480, h: 245, rl: 2, mak: 10,
      el: [e('V', 'V', 's 0', 60, 45, 60, 200, 12, 'sol'), e('R6', 'R', 's a', 60, 45, 180, 45, 6, 'ust'), e('B', 'cI', '0 a', 180, 200, 180, 45, 0, 'sag', { k: 1 / 3, ktr: ['s', 'a'], et: '2I_x' }), e('R2', 'R', 'a 0', 290, 45, 290, 200, 2, 'sag'), e('RL', 'R', 'a 0', 405, 45, 405, 200, 2, 'sol')],
      tel: [[[180, 45], [405, 45]], [[60, 200], [405, 200]]], dug: [[180, 45], [180, 200], [290, 45], [290, 200]], ix: { x: 82, y: 45, id: 'R6' },
    },
    ek2: {
      ad: 'Ek 2 (yalnız 0,5Vₓ)', rb: 'kΩ', ib: 'mA', w: 440, h: 245, rl: 2, mak: 10,
      el: [e('B', 'cV', 'y 0', 75, 45, 75, 200, 0, 'sol', { k: 0.5, ktr: ['a', '0'], et: '0,5V_x' }), e('R2', 'R', 'y a', 75, 45, 220, 45, 2, 'ust'), e('R4', 'R', 'a 0', 220, 45, 220, 200, 4, 'sag'), e('RL', 'R', 'a 0', 365, 45, 365, 200, 2, 'sol')],
      tel: [[[220, 45], [365, 45]], [[75, 200], [365, 200]]], dug: [[220, 45], [220, 200]],
    },
  };
  const bagimsiz = (d) => d.el.filter((x) => x.tip === 'V' || x.tip === 'I');
  const kapali = (d) => Object.fromEntries(bagimsiz(d).map((x) => [x.id, x.tip === 'V' ? 'tel' : 'kopuk']));

  // hal: id → 'tel' | 'kopuk' | 'yok'. o.RL: yük değeri, o.It: a ucuna basılan test akımı, o.Vt: test gerilimi
  function coz(d, hal, o) {
    o = o || {};
    const dal = [];
    d.el.forEach((x) => {
      const h = hal[x.id];
      if (h === 'kopuk' || h === 'yok') return;
      if (h === 'tel') dal.push({ id: x.id, tip: 'V', u: x.u, d: 0 });
      else if (x.tip === 'R') dal.push({ id: x.id, tip: 'R', u: x.u, R: x.id === 'RL' && o.RL != null ? o.RL : x.d });
      else dal.push({ id: x.id, tip: x.tip, u: x.u, d: x.d, k: x.k, ktr: x.ktr });
    });
    if (o.It) dal.push({ id: 'T', tip: 'I', u: ['0', 'a'], d: o.It });
    if (o.Vt != null) dal.push({ id: 'T', tip: 'V', u: ['a', '0'], d: o.Vt });
    return D.dugumCoz(dal, '0');
  }
  const vocBul = (d) => coz(d, { RL: 'yok' }).V.a;
  const rthBul = (d) => coz(d, { ...kapali(d), RL: 'yok' }, { It: 1 }).V.a;

  // ================================================================ çizim
  const etiketle = (x, y, yer, s, c, R) => {
    const u = R ? 19 : 26;
    const uh = R ? 19 : 31;
    return { sol: () => D.yazi(x - u, y, s, c, 'end'), sag: () => D.yazi(x + u, y, s, c, 'start'), ust: () => D.yazi(x, y - uh, s, c), alt: () => D.yazi(x, y + uh, s, c) }[yer]();
  };
  const uc = (x, y, ad, yon) => `<circle class="k9-uc" cx="${x}" cy="${y}" r="4.5"/>` + D.yazi(x + (yon === 'sag' ? 14 : 0), y + (yon === 'ust' ? -16 : yon === 'alt' ? 17 : 0), ad, 'dv-vur');
  // Uçların arasına ne yazılacak: 'voc' | 'rth' | 'test' | '' (yük takılı)
  function ciz(d, hal, o) {
    o = o || {};
    const s = o.s;
    let z = d.tel.map((t) => D.tel(t)).join('');
    const Y = d.el.find((x) => x.id === 'RL');
    d.el.forEach((x) => {
      const h = hal[x.id] || 'var';
      if (h === 'yok') return;
      const mx = (x.x1 + x.x2) / 2;
      const my = (x.y1 + x.y2) / 2;
      const dik = x.x1 === x.x2;
      const by = yonu(x);
      const [dx, dy] = D.VEK[by];
      if (h === 'kopuk') {
        const a = [mx - dx * 17, my - dy * 17];
        const b = [mx + dx * 17, my + dy * 17];
        z += D.tel([[x.x1, x.y1], a]) + D.tel([b, [x.x2, x.y2]]) + [a, b].map((k) => `<circle class="k9-kop" cx="${k[0]}" cy="${k[1]}" r="4"/>`).join('');
      } else z += D.tel([[x.x1, x.y1], [x.x2, x.y2]], h === 'tel' ? 'k9-tel' : '');
      const R = x.tip === 'R';
      const yuk = x.id === 'RL';
      if (h === 'var') z += R ? D.direnc(mx, my, { dik, cls: yuk ? 'k9-yuk' : '' }) : D.kaynak(mx, my, x.tip, x.tip.endsWith('V') ? D.ters(by) : by, { cls: x.tip[0] === 'c' ? 'vur' : '' });
      const ad = h === 'tel' ? 'tel' : h === 'kopuk' ? 'kopuk' : x.et || `${say(yuk && o.RL != null ? o.RL : x.d)} ${R ? d.rb : x.tip === 'V' ? 'V' : d.ib}`;
      z += etiketle(mx, my, x.yer, ad, h === 'var' ? (yuk ? 'k9-yad' : '') : 'k9-kad', R || h !== 'var');
      if (s && R && Math.abs(s.I[x.id]) > 1e-9) {
        const y = s.I[x.id] > 0 ? by : D.ters(by);
        const uz = (dik ? Math.abs(x.y2 - x.y1) : Math.abs(x.x2 - x.x1)) / 2;
        if (uz > 38 && !(d.ix && d.ix.id === x.id)) z += D.ok(mx - dx * (23 + (uz - 23) * 0.5), my - dy * (23 + (uz - 23) * 0.5), y, yuk ? '' : 'soluk');
      }
    });
    z += d.dug.map((q) => D.dugum(...q)).join('');
    const [x, y1, y2] = [Y.x1, Y.y1, Y.y2];
    const m = (y1 + y2) / 2;
    if (o.uc === 'test') {
      z += D.tel([[x, y1], [x, y2]]) + D.kaynak(x, m, 'V', 'yukari', { cls: 'k9-test' }) + D.yazi(x + 26, m, 'V_t', 'dv-vur', 'start');
      if (s && Math.abs(s.I.T) > 1e-9) z += D.ok(x, y1 + 26, s.I.T < 0 ? 'yukari' : 'asagi') + D.yazi(x + 13, y1 + 26, 'I_t', 'dv-akim', 'start');
    }
    if (o.uc) z += uc(x, y1, 'a', 'ust') + uc(x, y2, 'b', 'alt');
    if (o.uc === 'voc') z += D.yazi(x, y1 + 26, '+', 'dv-pol') + D.yazi(x, y2 - 26, '−', 'dv-pol') + D.yazi(x, m, 'V_oc', 'dv-vur');
    if (o.uc === 'rth') z += D.tel([[x + 48, m], [x + 12, m]], 'k9-bak') + D.ok(x + 10, m, 'sol', 'k9-bok') + D.yazi(x + 32, m - 18, 'R_th', 'k9-kad');
    if (!o.uc) z += D.yazi(x + 25, m - 38, '+', 'dv-pol') + D.yazi(x + 25, m + 38, '−', 'dv-pol') + D.yazi(x + 17, m, 'V_o', 'dv-vur', 'start');
    if (d.ix && s) z += D.ok(d.ix.x + (s.I[d.ix.id] < 0 ? 4 : 0), d.ix.y, s.I[d.ix.id] < 0 ? 'sol' : 'sag') + D.yazi(d.ix.x + 2, d.ix.y - 18, 'I_x', 'dv-akim');
    return D.svg(d.w, d.h, z, o.ad || d.ad);
  }
  // V_oc, seri R_th ve yük: hep aynı üç elemanlı devre. RL null: uçlar açık
  function esdeger(d, voc, rth, RL, I) {
    const c = RL == null ? '' : 'var';
    let z = D.tel([[84, 45], [265, 45]]) + D.tel([[84, 45], [84, 200], [265, 200]]);
    if (c) z += D.tel([[265, 45], [265, 200]]);
    if (I) z += D.yuk([[84, 200], [84, 45], [265, 45], [265, 200], [84, 200]], 10 + 26 * Math.min(1, I));
    z += D.kaynak(84, 122, 'V', 'yukari', { cls: 'k9-es' }) + D.yazi(58, 122, `${say(voc)} V`, 'dv-ad', 'end') + D.direnc(176, 45, { cls: 'k9-es' }) + D.yazi(176, 24, `${say(rth)} ${d.rb}`, 'dv-ad');
    if (c) z += D.direnc(265, 122, { dik: true, cls: 'k9-yuk' }) + D.yazi(246, 122, `${say(RL)} ${d.rb}`, 'k9-yad', 'end') + D.yazi(290, 84, '+', 'dv-pol') + D.yazi(290, 160, '−', 'dv-pol') + D.yazi(282, 122, 'V_o', 'dv-vur', 'start');
    else z += D.yazi(265, 122, 'V_oc', 'dv-vur') + D.yazi(265, 71, '+', 'dv-pol') + D.yazi(265, 174, '−', 'dv-pol');
    z += uc(265, 45, 'a', 'ust') + uc(265, 200, 'b', 'alt');
    return D.svg(352, 245, z, `Thevenin eşdeğeri: ${say(voc)} V, seri ${say(rth)} ${d.rb}`);
  }

  // Doğru grafiği: eksenler ve çizgiler. g: {x0,x1,y0,y1} sınırlar
  function grafik(g, ic, xad, yad, ad) {
    const W = 360;
    const H = 215;
    const X = (v) => 48 + ((v - g.x0) / (g.x1 - g.x0)) * (W - 92);
    const Y = (v) => H - 34 - ((v - g.y0) / (g.y1 - g.y0)) * (H - 62);
    const cz = (x1, y1, x2, y2, c) => `<line class="${c}" x1="${X(x1).toFixed(1)}" y1="${Y(y1).toFixed(1)}" x2="${X(x2).toFixed(1)}" y2="${Y(y2).toFixed(1)}"/>`;
    const nk = (x, y, c) => `<circle class="${c}" cx="${X(x).toFixed(1)}" cy="${Y(y).toFixed(1)}" r="6"/>`;
    const yz = (x, y, s, c, h, dx, dy) => D.yazi(X(x) + (dx || 0), Y(y) + (dy || 0), s, c, h);
    const z = cz(g.x0, 0, g.x1, 0, 'k9-ek') + cz(0, g.y0, 0, g.y1, 'k9-ek') + D.yazi(X(g.x1) + 6, Y(0), xad, 'dv-k', 'start') + D.yazi(X(0), Y(g.y1) - 13, yad, 'dv-k') + ic({ cz, nk, yz });
    return D.svg(W, H, z, ad);
  }
  const kirp = (f, x0, x1, y0, y1) => {
    // f: x → y azalan ya da artan doğru; kutunun içinde kalan parçası
    const m = (f(x1) - f(x0)) / (x1 - x0);
    const t = (y) => x0 + (y - f(x0)) / m;
    const s = [x0, x1, t(y0), t(y1)].filter((x) => x >= x0 - 1e-9 && x <= x1 + 1e-9 && f(x) >= y0 - 1e-9 && f(x) <= y1 + 1e-9).sort((a, b) => a - b);
    return [s[0], f(s[0]), s[s.length - 1], f(s[s.length - 1])];
  };

  // ================================================================ 1) asıl devre ile eşdeğer yan yana
  V.reg.thevKarsilastir = function (host) {
    const c = kart(host, 'Asıl devre ile Thevenin eşdeğeri aynı yükle', 'k9');
    let k = 'ornek';
    let RL = 6;
    let acik = false;
    let once = null;
    secim(c, 'Devre', ['ornek', '9.2', '9.4', '9.5'].map((x) => [x, DEV[x].ad]), k, (x) => {
      k = x;
      RL = DEV[k].rl;
      acik = false;
      once = null;
      kay.set(RL);
      ciz1();
    });
    const g = kutu(c, 'div', 'k9-cift');
    const [s1, s2] = ['Asıl devre', 'Thevenin eşdeğeri'].map((t) => {
      const b = kutu(g, 'div', 'k9-yan');
      b.append(el('div', 'k9-bas', t));
      const s = sahne(b);
      const o = kutu(b, 'div', 'k9-olc');
      return { s, o };
    });
    const r = kutu(c, 'div', 'k1-kaylar');
    const kay = kaydir(r, 'Yük RL', { min: 0, max: 40, step: 0.5, val: 6, yaz: (v) => `${say(v)} ${DEV[k].rb}` }, (v) => {
      RL = v;
      acik = false;
      ciz1();
    });
    const b = satir(c);
    dugme(b, 'Uçları kısa devre et', () => ayar(0), 'primary-soft');
    dugme(b, 'Yükü sök', () => ((acik = true), ciz1()), 'primary-soft');
    dugme(b, 'RL = Rth yap', () => ayar(Math.round(rthBul(DEV[k]) * 2) / 2), 'primary-soft');
    const alt = kutu(c, 'div', 'k1-iki k9-alt');
    const gr = sahne(alt);
    const ac = canli();
    alt.append(ac);
    function ayar(v) {
      RL = v;
      acik = false;
      kay.set(v);
      ciz1();
    }
    function ciz1() {
      const d = DEV[k];
      const voc = vocBul(d);
      const rth = rthBul(d);
      const isc = voc / rth;
      const s = acik ? coz(d, { RL: 'yok' }) : coz(d, RL ? {} : { RL: 'tel' }, { RL });
      const v = acik ? voc : s.V.a;
      const i = acik ? 0 : s.I.RL;
      const vE = acik ? voc : (voc * RL) / (rth + RL);
      const iE = acik ? 0 : voc / (rth + RL);
      s1.s.innerHTML = ciz(d, acik ? { RL: 'yok' } : RL ? {} : { RL: 'tel' }, { s, RL, uc: acik ? 'voc' : '' });
      s2.s.innerHTML = esdeger(d, voc, rth, acik ? null : RL, iE / isc);
      const yz = (a, b2) => M(`${acik ? 'V_oc' : 'V_o'} = `) + `<b>${say(a, 3)} V</b> ` + M('I_o = ') + `<b>${say(b2, 3)} ${d.ib}</b>`;
      s1.o.innerHTML = yz(v, i);
      s2.o.innerHTML = yz(vE, iE);
      gr.innerHTML = grafik({ x0: 0, x1: voc * 1.12, y0: 0, y1: isc * 1.12 }, (q) => {
        let z = q.cz(0, isc, voc, 0, 'k9-dog');
        if (!acik && RL) {
          const son = Math.min(voc * 1.1, isc * 1.1 * RL);
          z += q.cz(0, 0, son, son / RL, 'k9-yd');
        }
        z += q.yz(0, isc, `I_sc = ${say(isc)}`, 'dv-k', 'start', 9, -9) + q.yz(voc, 0, `V_oc = ${say(voc)}`, 'dv-k', 'middle', 0, 17);
        return z + q.nk(v, i, 'k9-nok');
      }, 'V', `I (${d.ib})`, 'Uçların akım–gerilim doğrusu ve yükün üzerindeki noktası');
      let t;
      if (acik) t = p('Uçlar açık, akım yok.', 'k1-hukum') + p(M(`R_th’den akım geçmiyor, düşüm 0. Uçlarda V_oc’nin tamamı var: ${say(voc)} V. Doğrunun sağ ucundasın.`));
      else if (!RL) t = p('Uçlar kısa devre.', 'k1-hukum') + p(M(`Yük gerilimi 0. V_oc’nin tamamı R_th’de düşüyor: I_sc = ${say(voc)} / ${say(rth)} = ${say(isc)} ${d.ib}. Doğrunun üst ucundasın.`));
      else {
        const du = iE * rth;
        t = p('İki devre aynı sonucu veriyor.', 'k1-hukum ak') + p(M(`Yük ${say(iE, 3)} ${d.ib} çekiyor. Bu akım R_th’de ${say(iE, 3)} · ${say(rth)} = ${say(du, 3)} V düşürüyor. Yüke ${say(voc)} − ${say(du, 3)} = ${say(voc - du, 3)} V kalıyor.`));
        if (once != null && once !== RL) t += p(M(RL > once ? 'R_L büyüdü: akım azaldı, içeride düşen gerilim azaldı, V_o yükseldi. Nokta doğru üzerinde V_oc’ye kaydı.' : 'R_L küçüldü: akım arttı, içeride daha çok gerilim düştü, V_o azaldı. Nokta I_sc’ye kaydı.'), 'k1-not');
        if (Math.abs(RL - rth) < 1e-9) t += p(M('R_L = R_th: gerilim tam ikiye bölündü, V_o = V_oc / 2.'), 'k1-not');
        once = RL;
      }
      const P = (dd) => bagimsiz(dd).reduce((a, x) => a + (x.tip === 'V' ? -s.I[x.id] * x.d : (s.V[x.u[1]] - s.V[x.u[0]]) * x.d), 0);
      const bp = d.ib === 'mA' ? 'mW' : 'W';
      ac.innerHTML = t + p(`İçerisi aynı değil: asıl devredeki kaynaklar toplam ${say(P(d))} ${bp}, eşdeğerdeki kaynak ${say(voc * iE)} ${bp} veriyor. Eşdeğerlik yalnız uçlar için.`, 'k1-kck');
    }
    ciz1();
  };

  // ================================================================ 2) adım adım: sök, V_oc, R_th, geri tak
  const oku = (s) => {
    s = String(s).trim().replace(/−/g, '-').replace(/,/g, '.');
    const m = s.match(/^(-?\d*\.?\d+)\s*(?:\/\s*(\d*\.?\d+))?\s*(?:V|k|kΩ|Ω)?$/i);
    return m && +(m[2] || 1) ? +m[1] / +(m[2] || 1) : NaN;
  };
  const yakin = (a, b) => Math.abs(a - b) <= Math.max(0.006, Math.abs(b) * 0.004);
  function giris(ust, ad, birim, fn) {
    const l = el('label', 'k9-gir', `<span>${M(ad)} =</span>`);
    const i = el('input', 'viz-in');
    Object.assign(i, { type: 'text', inputMode: 'text', autocomplete: 'off' });
    i.setAttribute('aria-label', ad.replace('_', ' ') + ', ' + birim);
    l.append(i, el('span', '', birim));
    ust.append(l);
    i.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        fn();
      }
    });
    return i;
  }
  V.reg.thevAdim = function (host) {
    const c = kart(host, 'Thevenin adımlarını yürüt', 'k9');
    let k = '9.1';
    let a = 0;
    const ADIM = ['Soru', '1. V_oc', '2. R_th', '3. Geri tak'];
    secim(c, 'Devre', ['9.1', 'İ9.1', '9.2', '9.3', '9.4', 'İ9.4', '9.5'].map((x) => [x, DEV[x].ad]), k, (x) => {
      k = x;
      git(0);
    });
    const sr = kutu(c, 'div', 'k9-adimlar');
    sr.setAttribute('role', 'group');
    sr.setAttribute('aria-label', 'Adım');
    const db = ADIM.map((t, i) => {
      const b = el('button', 'k9-adim', M(t));
      b.type = 'button';
      b.onclick = () => git(i);
      sr.append(b);
      return b;
    });
    const g = kutu(c, 'div', 'k1-iki');
    const s = sahne(g);
    const sag = kutu(g, 'div', 'k9-sag');
    const ac = canli();
    const gs = kutu(sag, 'div', 'k9-gs');
    sag.append(ac);
    const r = satir(c);
    const geri = dugme(r, '‹ Geri', () => git(a - 1));
    const ileri = dugme(r, 'İleri ›', () => git(a + 1), 'primary');
    function git(n) {
      a = Math.max(0, Math.min(3, n));
      const d = DEV[k];
      const voc = vocBul(d);
      const rth = rthBul(d);
      db.forEach((b, i) => {
        b.classList.toggle('on', i === a);
        b.classList.toggle('gec', i < a);
        b.setAttribute('aria-current', i === a ? 'step' : 'false');
      });
      geri.disabled = a === 0;
      ileri.disabled = a === 3;
      gs.innerHTML = '';
      if (a === 0) {
        s.innerHTML = ciz(d, {}, {});
        ac.innerHTML = p('Yük hangisi?', 'k1-hukum') + p(M(`V_o, mor çizili ${say(d.rl)} ${d.rb}’un gerilimi. Sorulan eleman yüktür. Birazdan onu söküp yerine iki açık uç bırakacağız: + ucun olduğu yer a, − ucun olduğu yer b.`)) + p('İleri düğmesiyle yükü sök.');
      } else if (a === 3) {
        const I = voc / (rth + d.rl);
        const vo = I * d.rl;
        s.innerHTML = esdeger(d, voc, rth, d.rl, 0.6);
        ac.innerHTML =
          p(M(`V_o = ${say(vo)} V`), 'k1-hukum ak') +
          p(`Kaynaklar yeniden açık ve hepsi tek kaynağın içinde. Yük, eşdeğer devreye takıldı. Tek göz kaldı:`) +
          p(M(`I = V_oc / (R_th + R_L) = ${say(voc)} / (${say(rth)} + ${say(d.rl)}) = ${say(I, 3)} ${d.ib}`), 'k1-h') +
          p(M(`V_o = R_L · I = ${say(d.rl)} · ${say(I, 3)} = ${say(vo)} V`), 'k1-h') +
          p(M(`Kontrol: asıl devreyi hiç indirgemeden çözünce de V_o = ${say(coz(d, {}).V.a)} V çıkıyor. V_o, V_oc’den (${say(voc)} V) küçük.`), 'k1-kck');
      } else {
        const v1 = a === 1;
        const dg = v1 ? voc : rth;
        const hal = v1 ? { RL: 'yok' } : { ...kapali(d), RL: 'yok' };
        s.innerHTML = ciz(d, hal, { uc: v1 ? 'voc' : 'rth', s: v1 ? coz(d, hal) : null });
        const ipucu = v1
          ? p('Yük söküldü, kaynaklar çalışıyor.', 'k1-hukum') + p('a ucuna giden yoldan akım geçemez. O yoldaki direncin düşümü 0’dır. Gri oklar kalan akımları gösteriyor.') + p(M('V_oc kaç volt? Hesapla ve yaz.'))
          : p('Yük hâlâ sökük, kaynaklar kapandı.', 'k1-hukum') + p('Gerilim kaynağının yerine tel, akım kaynağının yerine kopuk uç kondu. a’dan içeri gir, b’ye kadar yürü.') + p(M(`R_th kaç ${d.rb}? Hesapla ve yaz.`));
        ac.innerHTML = ipucu;
        const bak = () => {
          const x = oku(inp.value);
          if (isNaN(x)) return (ac.innerHTML = ipucu + p('Bir sayı yaz. Örnek: 5,6 ya da 10/3.', 'k1-not'));
          if (yakin(x, dg)) return goster(true);
          const h = (v1 ? d.vh : d.rh).find(([q]) => yakin(x, q));
          ac.innerHTML = p(`${say(x)} değil.`, 'k1-hukum pa') + p(M(h ? h[1] : yakin(-x, dg) ? 'Büyüklük doğru, işaret ters. + ucu a’da.' : v1 ? 'Gri okları izle: hangi dirençten kaç akım geçiyor? b’den a’ya yürürken gerilimleri işaretleriyle topla.' : 'a’dan yürü. Geçmek zorunda olduğun direnç seri, yolun ayrılıp birleştiği kollar paralel.')) + p('Yeniden dene ya da çözümü aç.');
        };
        const goster = (ok) => (ac.innerHTML = p(ok === true ? 'Doğru.' : 'Çözüm', 'k1-hukum ak') + `<ol class="k9-ol">${(v1 ? d.voc : d.rth).map((t) => `<li>${M(t)}</li>`).join('')}</ol>` + p(v1 ? M('Şimdi R_th’ye geç. Kaynakları kapatmayı unutma.') : M('İki sayı da hazır. Yükü geri tak.')));
        const inp = giris(gs, v1 ? 'V_oc' : 'R_th', v1 ? 'V' : d.rb, bak);
        dugme(gs, 'Kontrol et', bak, 'primary-soft');
        dugme(gs, 'Çözümü aç', goster);
      }
    }
    git(0);
  };

  // ================================================================ merdiven devre çizici (antrenman ve kesit)
  // liste: ['V', değer] | ['sR', R] seri | ['pR', R] paralel | ['pI', I] paralel, + yukarı | ['yR', R] yük | ['uc', yazı]
  function merdiven(liste, o) {
    o = o || {};
    const y1 = 50;
    const y2 = 195;
    const my = 122;
    let x = 76;
    let z = '';
    const kes = [];
    liste.forEach(([t, d], i) => {
      if (t === 'V') {
        z += D.tel([[x, y1], [x, y2]]) + D.kaynak(x, my, 'V', 'yukari', { cls: o.es && i === 0 ? 'k9-es' : '' }) + D.yazi(x - 26, my, `${say(d)} V`, '', 'end');
        kes.push(x + 26);
      } else if (t === 'sR') {
        const es = o.es && i === 1 && o.rthVar;
        z += D.tel([[x, y1], [x + 106, y1]]) + D.tel([[x, y2], [x + 106, y2]]) + D.direnc(x + 60, y1, { cls: es ? 'k9-es' : '' }) + D.yazi(x + 60, y1 - 20, `${say(d)} kΩ`);
        x += 106;
        kes.push(x - 11);
      } else if (t === 'uc') {
        z += D.tel([[x, y1], [x + 34, y1]]) + D.tel([[x, y2], [x + 34, y2]]);
        x += 34;
        z += uc(x, y1, 'a', 'ust') + uc(x, y2, 'b', 'alt') + (d ? D.yazi(x, my, d, 'dv-vur') + D.yazi(x, y1 + 26, '+', 'dv-pol') + D.yazi(x, y2 - 26, '−', 'dv-pol') : '');
      } else {
        // paralel eleman: önceki seri ise aynı düğüme, paralel ise 72 px sağa
        const on = liste[i - 1][0];
        const ek = on === 'sR' ? 20 : 92;
        if (ek) z += D.tel([[x, y1], [x + ek, y1]]) + D.tel([[x, y2], [x + ek, y2]]);
        x += ek;
        z += D.tel([[x, y1], [x, y2]]);
        if (t === 'pI') z += D.kaynak(x, my, 'I', d < 0 ? 'asagi' : 'yukari') + D.yazi(x + 25, my, `${say(Math.abs(d))} mA`, '', 'start');
        else z += D.direnc(x, my, { dik: true, cls: t === 'yR' ? 'k9-yuk' : '' }) + D.yazi(x + 18, my, `${say(d)} kΩ`, t === 'yR' ? 'k9-yad' : '', 'start');
        if (t !== 'yR') z += D.dugum(x, y1) + D.dugum(x, y2);
        kes.push(x + 24);
      }
    });
    const w = x + 72;
    if (o.kesit != null) {
      const k = kes[o.kesit];
      z = `<rect class="k9-golge" x="4" y="8" width="${k - 4}" height="222" rx="8"/>` + z + `<line class="k9-kes" x1="${k}" x2="${k}" y1="8" y2="230"/>`;
    }
    return D.svg(w, 238, z, o.ad || 'Merdiven devre');
  }

  // ================================================================ 3) antrenman
  const CIFT = [[3, 6], [6, 3], [4, 12], [12, 4], [6, 12], [12, 6], [4, 4], [6, 6], [8, 8], [10, 10], [10, 40], [2, 2]];
  V.reg.thevAntrenman = function (host) {
    const c = kart(host, 'V oc ve R th antrenmanı', 'k9');
    const bas = kutu(c, 'div', 'k1-bas');
    bas.innerHTML = `<b>${M('Uçlardan görülen V_oc ve R_th kaç?')}</b><span class="k1-puan"></span>`;
    const puan = bas.querySelector('.k1-puan');
    const g = kutu(c, 'div', 'k1-iki');
    const s = sahne(g);
    const sag = kutu(g, 'div', 'k9-sag');
    const gs = kutu(sag, 'div', 'k9-gs');
    const ac = canli();
    sag.append(ac);
    let q;
    let dogru = 0;
    let top = 0;
    let bitti = false;
    const iV = giris(gs, 'V_oc', 'V', bak);
    const iR = giris(gs, 'R_th', 'kΩ', bak);
    const r = satir(c);
    const bK = dugme(r, 'Kontrol et', bak, 'primary');
    const bC = dugme(r, 'Çözümü aç', () => bitir(false), 'primary-soft');
    const bY = dugme(r, 'Yeni devre', yeni, 'primary-soft');
    const rnd = (l) => l[Math.floor(Math.random() * l.length)];
    function yeni() {
      const [r1, r2] = rnd(CIFT);
      const rp = (r1 * r2) / (r1 + r2);
      const a = rnd([1, 2, 3]); // R2 üzerindeki akım katsayısı: V tam bölünsün
      const v = (r1 + r2) * a > 48 ? r1 + r2 : (r1 + r2) * a;
      const tip = top < 1 ? 0 : rnd([0, 1, 1, 2]);
      const i = tip ? rnd([1, 2, 3]) * (tip === 2 ? -1 : 1) : 0;
      const r3 = rnd([1, 2, 3, 4, 5]);
      q = { v, r1, r2, i, r3, rp, voc: (v * r2) / (r1 + r2) + i * rp, rth: rp + r3 };
      bitti = false;
      bK.disabled = bC.disabled = false;
      iV.value = iR.value = '';
      s.innerHTML = merdiven([['V', v], ['sR', r1], ['pR', r2], ...(i ? [['pI', i]] : []), ['sR', r3], ['uc', 'V_oc']]);
      ac.innerHTML = p(M(`Önce kaynaklar açıkken V_oc’yi, sonra kaynaklar kapalıyken R_th’yi bul.${i ? ' Akım kaynağının okuna dikkat et.' : ''}`));
    }
    const hata = () => {
      const V0 = oku(iV.value);
      const R0 = oku(iR.value);
      const o = [];
      const b = (x, y) => yakin(x, y);
      const vb = (q.v * q.r2) / (q.r1 + q.r2);
      if (isNaN(V0)) o.push([0, 'V_oc için bir sayı yaz.']);
      else if (b(V0, q.voc)) o.push([1, 'V_oc doğru.']);
      else if (q.i && b(V0, vb)) o.push([0, `V_oc: akım kaynağını unuttun. ${say(Math.abs(q.i))} mA’in de katkısı var.`]);
      else if (q.i && b(V0, vb - q.i * q.rp)) o.push([0, 'V_oc: akım kaynağının yönünü ters aldın. Ok yukarıysa gerilimi yükseltir, aşağıysa düşürür.']);
      else if (b(V0, q.v)) o.push([0, `V_oc: ${say(q.r1)} kΩ’dan akım geçiyor, kaynağın tamamı uca ulaşmaz.`]);
      else if (b(V0, (q.v * q.r1) / (q.r1 + q.r2))) o.push([0, 'V_oc: gerilim bölmede yanlış direnci üste yazdın. Uçlara paralel olan direnç üste gelir.']);
      else if (q.i && b(V0, vb + q.i * q.rth)) o.push([0, `V_oc: akım kaynağının akımı uçtaki ${say(q.r3)} kΩ’dan geçmez, o uç açık.`]);
      else o.push([0, `V_oc yanlış. Önce ${say(q.r3)} kΩ’u unut, akımı yok. Orta düğümün gerilimini bul.`]);
      if (isNaN(R0)) o.push([0, 'R_th için bir sayı yaz.']);
      else if (b(R0, q.rth)) o.push([1, 'R_th doğru.']);
      else if (b(R0, q.rp)) o.push([0, `R_th: uçtaki ${say(q.r3)} kΩ’u unuttun. a’dan girince ondan geçmek zorundasın.`]);
      else if (b(R0, q.r1 + q.r2 + q.r3)) o.push([0, `R_th: ${say(q.r1)} ile ${say(q.r2)} kΩ seri değil. Gerilim kaynağı tel olunca paralel oldular.`]);
      else if (b(R0, q.r2 + q.r3)) o.push([0, `R_th: gerilim kaynağının yerini boş bırakmışsın. Tel koyunca ${say(q.r1)} kΩ da devrede kalır.`]);
      else if (b(R0, q.r3)) o.push([0, `R_th: ${say(q.r1)} ve ${say(q.r2)} kΩ’u da kısa devre saymışsın. Akım kaynağının yerine tel konmaz.`]);
      else o.push([0, 'R_th yanlış. a’dan b’ye yürü: önce zorunlu yol, sonra ayrılan kollar.']);
      return o;
    };
    function bak() {
      if (bitti) return;
      const h = hata();
      if (h.every(([d]) => d)) return bitir(true);
      ac.innerHTML = `<ul class="k9-ul">${h.map(([d, t]) => `<li class="${d ? 'd' : 'y'}">${M(t)}</li>`).join('')}</ul>`;
    }
    function bitir(ok) {
      if (bitti) return;
      bitti = true;
      top++;
      if (ok) dogru++;
      bK.disabled = bC.disabled = true;
      const vb = (q.v * q.r2) / (q.r1 + q.r2);
      const l = [`Uçtaki ${say(q.r3)} kΩ boşta. ${say(q.v)} V bölünür: ${say(q.v)} · ${say(q.r2)}/${say(q.r1 + q.r2)} = ${say(vb)} V.`];
      if (q.i) l.push(`Akım kaynağı ${say(q.r1)} ∥ ${say(q.r2)} = ${say(q.rp)} kΩ görür: ${say(Math.abs(q.i))} · ${say(q.rp)} = ${say(Math.abs(q.i) * q.rp)} V. Ok ${q.i > 0 ? 'yukarı, ekle' : 'aşağı, çıkar'}.`);
      l.push(`V_oc = ${say(q.voc)} V.`, `Kaynaklar kapalı: ${say(q.r1)} ∥ ${say(q.r2)} = ${say(q.rp)} kΩ, seri ${say(q.r3)} kΩ. R_th = ${say(q.rth)} kΩ.`);
      ac.innerHTML = p(ok ? 'İkisi de doğru.' : 'Çözüm', 'k1-hukum' + (ok ? ' ak' : '')) + `<ol class="k9-ol">${l.map((t) => `<li>${M(t)}</li>`).join('')}</ol>`;
      puan.textContent = `Doğru: ${dogru} / ${top}`;
      if (c.contains(document.activeElement)) bY.focus();
    }
    yeni();
  };

  // ================================================================ 4) kesiti yürüt
  const MER = {
    9.3: { ad: 'Soru 9.3', l: [['V', 12], ['sR', 3], ['pR', 6], ['sR', 2], ['pI', 2], ['sR', 4], ['yR', 8]] },
    'İ9.3': { ad: 'İkiz 9.3', l: [['V', 18], ['sR', 6], ['pR', 3], ['sR', 4], ['pI', 3], ['sR', 2], ['yR', 4]] },
    9.2: { ad: 'Kendi değerlerin', l: [['V', 24], ['sR', 4], ['pR', 12], ['sR', 1], ['pI', -2], ['sR', 2], ['yR', 6]] },
  };
  function ilerle([v, r], [t, d]) {
    if (t === 'sR') return [v, r + d];
    if (t === 'pR') return [(v * d) / (r + d), (r * d) / (r + d)];
    return [v + d * r, r];
  }
  V.reg.kesitYurut = function (host) {
    const c = kart(host, 'Kesiti sağa kaydır, soldaki parçayı indir', 'k9');
    let k = '9.3';
    let n = 0;
    secim(c, 'Devre', Object.entries(MER).map(([a, b]) => [a, b.ad]), k, (x) => {
      k = x;
      n = 0;
      kay.set(0);
      ayarSatir.hidden = x !== '9.2';
      ciz4();
    });
    const ayarSatir = kutu(c, 'div', 'k1-kaylar k9-ayar');
    ayarSatir.hidden = true;
    const oz = MER['9.2'].l;
    [['Kaynak', 0, 6, 48, 6, ' V'], ['Paralel direnç', 2, 2, 24, 2, ' kΩ'], ['Akım kaynağı (artı: yukarı)', 4, -4, 4, 1, ' mA']].forEach(([ad, i, min, max, step, b]) => kaydir(ayarSatir, ad, { min, max, step, val: oz[i][1], yaz: (v) => say(v) + b }, (v) => ((oz[i] = [oz[i][0], v]), ciz4())));
    const s1 = sahne(c);
    const r0 = kutu(c, 'div', 'k1-kaylar');
    const kay = kaydir(r0, 'Kesitin yeri', { min: 0, max: 5, val: 0, yaz: (v) => `${v + 1}. durak` }, (v) => {
      n = v;
      ciz4();
    });
    const r = satir(c);
    const bG = dugme(r, '‹ Geri', () => git(n - 1));
    const bI = dugme(r, 'Bir eleman daha geç ›', () => git(n + 1), 'primary');
    const git = (x) => {
      n = Math.max(0, Math.min(5, x));
      kay.set(n);
      ciz4();
    };
    const alt = kutu(c, 'div', 'k1-iki k9-alt');
    const b2 = kutu(alt, 'div', 'k9-yan');
    b2.append(el('div', 'k9-bas', 'Gölgeli parça indirildikten sonra'));
    const s2 = sahne(b2);
    const ac = canli();
    alt.append(ac);
    function ciz4() {
      const l = MER[k].l;
      const iz = [[l[0][1], 0]];
      for (let i = 1; i <= 5; i++) iz.push(ilerle(iz[i - 1], l[i]));
      const [v, rr] = iz[n];
      s1.innerHTML = merdiven(l, { kesit: n, ad: `${MER[k].ad}, kesit ${n + 1}. durakta` });
      // eşdeğer + kesitin sağında kalanlar
      s2.innerHTML = merdiven([['V', v], ...(rr ? [['sR', rr]] : []), ...l.slice(n + 1)], { es: true, rthVar: rr > 0, ad: `Soldaki parça ${say(v)} V ve ${say(rr)} kΩ oldu` });
      bG.disabled = n === 0;
      bI.disabled = n === 5;
      const [pv, pr] = iz[Math.max(0, n - 1)];
      const [t, d] = l[n];
      let h = p(M(`V_th = ${say(v)} V, R_th = ${say(rr)} kΩ`), 'k1-hukum');
      if (!n) h += p('Kesitin solunda yalnız gerilim kaynağı var. Seri direnci yok, eşdeğeri kendisidir. Bir eleman daha geç.');
      else if (t === 'sR') h += p(`<b>${say(d)} kΩ seri</b> geçildi.`) + p(M(`Uç açık, bu dirençten akım geçmez: V_th aynı kaldı (${say(v)} V). R_th’ye eklendi: ${say(pr)} + ${say(d)} = ${say(rr)} kΩ.`));
      else if (t === 'pR') h += p(`<b>${say(d)} kΩ paralel</b> geçildi.`) + p(M(`Gerilim bölündü: ${say(pv)} · ${say(d)}/(${say(pr)} + ${say(d)}) = ${say(v)} V. Direnç paralel oldu: ${say(pr)} ∥ ${say(d)} = ${say(rr)} kΩ. İkisi de küçüldü.`));
      else if (!d) h += p('Akım kaynağı 0 mA: kopuk uç gibi. Hiçbir şey değişmedi.');
      else h += p(`<b>${say(Math.abs(d))} mA akım kaynağı</b> geçildi.`) + p(M(`Uç açık, akımın tamamı R_th’den ${d > 0 ? 'geçer. Ok yukarı, gerilim yükselir' : 'çekilir. Ok aşağı, gerilim düşer'}: ${say(pv)} ${d > 0 ? '+' : '−'} ${say(Math.abs(d))} · ${say(pr)} = ${say(v)} V. Kapatınca kopuk olduğu için R_th değişmedi.`));
      if (n === 5) {
        const y = l[6][1];
        h += p(M(`Geriye yalnız yük kaldı: V_o = ${say(v)} · ${say(y)}/(${say(rr)} + ${say(y)}) = `) + `<b>${say((v * y) / (rr + y))} V</b>`, 'k1-not');
      } else if (n === 3 && k !== '9.2') h += p('Burası çözümdeki 1. kesit.', 'k1-kck');
      else if (n === 4 && k !== '9.2') h += p('Burası çözümdeki 2. kesit.', 'k1-kck');
      h += `<table class="k1-tb k9-tb"><thead><tr><th>Durak</th><th>${M('V_th')} (V)</th><th>${M('R_th')} (kΩ)</th></tr></thead><tbody>${iz.map(([a, b], i) => (i > n ? '' : `<tr${i === n ? ' class="simdi"' : ''}><th>${i + 1}</th><td>${say(a)}</td><td>${say(b)}</td></tr>`)).join('')}</tbody></table>`;
      ac.innerHTML = h;
    }
    ciz4();
  };

  // ================================================================ 5) test kaynağı
  V.reg.testKaynagi = function (host) {
    const c = kart(host, 'Uçlara test kaynağı bağla', 'k9');
    let k = 'ek1';
    let acik = false;
    let vt = 6;
    secim(c, 'Devre', [['ek1', DEV.ek1.ad], ['ek2', DEV.ek2.ad], ['9.1', 'Soru 9.1 (bağımlı kaynak yok)']], k, (x) => {
      k = x;
      ciz5();
    });
    const ks = secim(c, 'Bağımsız kaynaklar', [['0', 'Bağımsız kaynaklar kapalı'], ['1', 'Bağımsız kaynaklar açık']], '0', (x) => {
      acik = x === '1';
      ciz5();
    });
    const g = kutu(c, 'div', 'k9-cift');
    const s1 = sahne(g);
    const s2 = sahne(g);
    const r = kutu(c, 'div', 'k1-kaylar');
    const kay = kaydir(r, 'Test gerilimi Vt', { min: -12, max: 12, step: 1, val: 6, yaz: (v) => say(v) + ' V' }, (v) => {
      vt = v;
      ciz5();
    });
    const b = satir(c);
    dugme(b, 'Vt’yi iki katına çıkar', () => {
      vt = Math.abs(vt * 2) > 12 ? Math.sign(vt) * 3 : vt * 2 || 3;
      kay.set(vt);
      ciz5();
    }, 'primary-soft');
    dugme(b, 'Vt = 0 (uçlar kısa devre)', () => ((vt = 0), kay.set(0), ciz5()), 'primary-soft');
    const ac = canli();
    c.append(ac);
    function ciz5() {
      const d = DEV[k];
      const varMi = bagimsiz(d).length > 0;
      const voc = vocBul(d);
      const rth = rthBul(d);
      const kap = kapali(d);
      const A = acik && varMi;
      ks(acik ? '1' : '0');
      const hal = { ...(A ? {} : kap), RL: 'yok' };
      const s = coz(d, hal, { Vt: vt });
      const it = -s.I.T;
      s1.innerHTML = ciz(d, hal, { s, uc: 'test' });
      const ym = Math.max(12 / rth, 1);
      s2.innerHTML = grafik({ x0: -13, x1: 13, y0: -ym * 1.1, y1: ym * 1.1 }, (q) => {
        const f0 = (x) => x / rth;
        const f1 = (x) => (x - voc) / rth;
        const L = (f, cl) => q.cz(...kirp(f, -12.5, 12.5, -ym * 1.08, ym * 1.08), cl);
        let z = L(f0, A ? 'k9-dog kes' : 'k9-dog');
        if (A) z += L(f1, 'k9-dog') + q.yz(voc, 0, `V_oc = ${say(voc)}`, 'dv-k', 'start', 6, 15);
        return Math.abs(it) <= ym * 1.1 ? z + q.nk(vt, it, 'k9-nok') : z;
      }, 'V_t', `I_t (${d.ib})`, 'Test gerilimine karşı test akımı');
      const bg = d.el.find((x) => x.tip[0] === 'c');
      let h = p(M(`V_t = ${say(vt)} V → I_t = ${say(it)} ${d.ib}`), 'k1-hukum');
      if (k === 'ek1') h += p(M(`I_x = ${say(s.I.R6)} mA, bağımlı kaynak 2I_x = ${say(s.I.B)} mA. ${s.I.B < -1e-9 ? 'Değeri eksi: okunun tersine, düğümden akım çekiyor.' : s.I.B > 1e-9 ? 'Düğüme akım basıyor.' : ''}`));
      if (k === 'ek2') h += p(M(`V_x = V_t = ${say(vt)} V, bağımlı kaynak 0,5V_x = ${say(0.5 * vt)} V. 4 kΩ’dan ${say(s.I.R4)} mA, 2 kΩ’dan ${say(-s.I.R2)} mA. Toplam I_t.`));
      if (!A) {
        h += vt
          ? p(M(`R_th = V_t / I_t = ${say(vt)} / ${say(it)} = `) + `<b>${say(vt / it)} kΩ</b>. ` + M('V_t’yi değiştir: I_t aynı oranda değişir, bölüm değişmez.'))
          : p(M('V_t = 0 iken I_t de 0. Bölüm 0/0 olur, bir şey söylemez. Sıfırdan farklı bir değer seç.'));
        if (acik && !varMi) h += p('Bu devrede bağımsız kaynak yok, açılacak bir şey de yok. Doğru zaten sıfırdan geçiyor.', 'k1-not');
      } else {
        h += p(M(`Bağımsız kaynak açıkken V_t / I_t artık R_th değildir. Doğru sağa kaydı, akımı V_t = V_oc = ${say(voc)} V’ta sıfırlıyor. Bağıntı: I_t = (V_t − V_oc) / R_th = (${say(vt)} − ${say(voc)}) / ${say(rth)} = ${say((vt - voc) / rth)} mA.`));
        h += p(vt ? 'İki çizgi paralel: eğim aynı, yalnız yeri değişti. Eğimi belirleyen dirençler ve bağımlı kaynaktır.' : M(`V_t = 0: uçlar kısa devre. Devreden dışarı ${say(-it)} mA akıyor, bu I_sc’dir. V_oc / I_sc = ${say(voc)} / ${say(-it)} = ${say(-voc / it)} kΩ, yine R_th.`), 'k1-not');
      }
      if (!bg) h += p(M('Bağımlı kaynak olmadığı için buna gerek yoktu: 1 + 2 = 3 kΩ hemen görülüyordu.'), 'k1-kck');
      ac.innerHTML = h;
    }
    ciz5();
  };

  V.konu09 = { DEV, MER, vocBul, rthBul, coz, ilerle, kapali, bagimsiz };
})();

/* Konu 10 arayüzleri: norKarsilastir, norKisa, norDisari, norAdim */
(function () {
  'use strict';
  const V = window.BZV;
  const D = V.D;
  const el = V.el;
  const { say, kart, kaydir, secim, dugme, canli } = D;
  const M = (s) => D.html(s); // "I_sc" → italik I, alt simge sc
  const kutu = (c, etiket, cls, ic) => {
    const e = el(etiket, cls, ic);
    c.append(e);
    return e;
  };
  const sahne = (c) => kutu(c, 'div', 'viz-stage k1-sahne k10-sahne');
  const satir = (c) => kutu(c, 'div', 'viz-row k1-sat');
  const p = (h, cls) => `<p${cls ? ` class="${cls}"` : ''}>${h}</p>`;
  const EPS = 1e-7;

  // ================================================================ devre modeli
  // e(id, tip, uçlar, x1,y1, x2,y2, değer, etiket yeri): eleman kolun ortasında. V'de ilk uç +, I'da ok ilk uçtan ikinciye.
  // 'RL' yükü a'dan 0'a (b) iner. Birimler kΩ, mA, V.
  const e = (id, tip, u, x1, y1, x2, y2, d, yer) => ({ id, tip, u: u.split(' '), x1, y1, x2, y2, d, yer });
  const yonu = (d) => (d.x1 === d.x2 ? (d.y2 > d.y1 ? 'asagi' : 'yukari') : d.x2 > d.x1 ? 'sag' : 'sol');
  const tek = (r1, r2, i, v, rl) => ({
    w: 460, h: 245,
    el: [e('R1', 'R', 'x p', 60, 200, 60, 45, r1, 'sag'), e('R2', 'R', 'p x', 60, 45, 200, 45, r2, 'ust'), e('I', 'I', '0 x', 200, 200, 200, 45, i, 'sag'), e('V', 'V', 'a x', 375, 45, 200, 45, v, 'ust'), e('RL', 'R', 'a 0', 375, 45, 375, 200, rl, 'sol')].map((x) => (x.id === 'R1' ? { ...x, u: ['0', 'p'] } : x)),
    tel: [[[60, 200], [375, 200]]], dug: [[200, 45], [200, 200]], ad3: [['X', 200, 27]],
  });
  const katli = (v, i, ro, ru, ra, rl) => ({
    w: 440, h: 285,
    el: [e('V', 'V', 't l', 70, 40, 70, 140, v, 'sol'), e('I', 'I', '0 l', 70, 240, 70, 140, i, 'sol'), e('Ro', 'R', 'l m', 70, 140, 205, 140, ro, 'ust'), e('Ru', 'R', 't m', 205, 40, 205, 140, ru, 'sag'), e('Ra', 'R', 'm 0', 205, 140, 205, 240, ra, 'sag'), e('RL', 'R', 'a 0', 355, 40, 355, 240, rl, 'sol')].map((x) => ({ ...x, u: x.u.map((q) => (q === 't' ? 'a' : q)) })),
    tel: [[[70, 40], [355, 40]], [[70, 240], [355, 240]]], dug: [[205, 40], [205, 140], [205, 240], [70, 140]], ad3: [['T', 205, 22], ['M', 222, 140], ['L', 54, 140]],
  });
  // Merdiven devre: [tür, değer] listesi. 'V' ve 'I' en başta/arada dikey, 's' seri direnç, 'p' paralel direnç, 'i' dikey akım kaynağı, 'v' dikey kolda R + V
  function merdiven(liste, rl, adlar) {
    const E = [];
    const tel = [];
    const dug = [];
    const ad3 = [];
    const Y1 = 45;
    const Y2 = 200;
    let x = 62;
    let n = 's0';
    let bos = true; // bu x'te henüz dikey eleman yok
    let say_ = 0;
    const git = (dx) => {
      tel.push([[x, Y1], [x + dx, Y1]]);
      x += dx;
      bos = true;
    };
    liste.forEach(([t, d, ek], k) => {
      if (t === 's') {
        const son = k === liste.length - 1 || !liste.slice(k + 1).some((q) => q[0] === 's');
        const m = son && !liste.slice(k + 1).some((q) => 'pi'.includes(q[0])) ? 'a' : son ? 'a' : 'n' + ++say_;
        E.push(e('R' + k, 'R', `${n} ${m}`, x, Y1, x + 108, Y1, d, 'ust'));
        x += 108;
        n = m;
        bos = true;
        if (m !== 'a') ad3.push([(adlar || 'XYZ')[say_ - 1], x, 27]);
        return;
      }
      if (!bos) git(98);
      if (t === 'V') E.push(e('V' + k, 'V', `${n} 0`, x, Y1, x, Y2, d, 'sol'));
      if (t === 'p') E.push(e('R' + k, 'R', `${n} 0`, x, Y1, x, Y2, d, 'sag'));
      if (t === 'i') E.push(e('I' + k, 'I', `0 ${n}`, x, Y2, x, Y1, d, 'sag'));
      if (t === 'v') {
        // seri R + V kolu: ek -1 ise + ucu altta
        E.push(e('R' + k, 'R', `${n} k${k}`, x, Y1, x, 122, d[0], 'sag'));
        E.push(ek < 0 ? e('V' + k, 'V', `0 k${k}`, x, Y2, x, 122, d[1], 'sag') : e('V' + k, 'V', `k${k} 0`, x, 122, x, Y2, d[1], 'sag'));
      }
      if (x > 62) dug.push([x, Y1], [x, Y2]);
      bos = false;
    });
    const x0 = x;
    x += bos ? 40 : 130;
    tel.push([[x0, Y1], [x, Y1]], [[62, Y2], [x, Y2]]);
    // dikey elemanı olmayan ilk düğüm adı 's0' ise ve hiç seri direnç yoksa a'dır
    const sonAd = n;
    E.push(e('RL', 'R', 'a 0', x, Y1, x, Y2, rl, 'sol'));
    E.forEach((q) => (q.u = q.u.map((u) => (u === sonAd ? 'a' : u))));
    return { w: x + 82, h: 245, el: E, tel, dug, ad3 };
  }
  const odev = (i1, ra, rab, rb, v, rbc, rr, i2) => ({
    w: 500, h: 262, ioX: 356,
    el: [e('I1', 'I', '0 A', 38, 215, 38, 50, i1, 'sag'), e('Ra', 'R', 'A 0', 122, 50, 122, 215, ra, 'sag'), e('Rab', 'R', 'A M', 122, 50, 226, 50, rab, 'ust'), e('Rb', 'R', 'M k', 226, 50, 226, 130, rb, 'sag'), e('V', 'V', 'k 0', 226, 130, 226, 215, v, 'sag'), e('Rbc', 'R', 'M a', 226, 50, 330, 50, rbc, 'ust'), e('RL', 'R', 'a 0', 388, 50, 388, 215, rr, 'sol'), e('I2', 'I', '0 a', 472, 215, 472, 50, i2, 'sol')],
    tel: [[[38, 50], [122, 50]], [[330, 50], [388, 50]], [[38, 215], [388, 215]]],
    dug: [[122, 50], [122, 215], [226, 50], [226, 215]], ad3: [['A', 122, 32], ['M', 226, 32]],
    sag: { tel: [[[388, 50], [472, 50]], [[388, 215], [472, 215]]], id: ['I2'], dug: [[388, 50], [388, 215]] },
  });
  const DEV = {
    ornek: { ad: 'İlk örnek', ...merdiven([['V', 12], ['s', 3], ['p', 6]], 6) },
    10.1: { ad: 'Soru 10.1', ...tek(1, 2, 2, 3, 6) },
    'İ10.1': { ad: 'İkiz 10.1', ...tek(2, 2, 3, 8, 4) },
    10.2: { ad: 'Soru 10.2 (sayılarla)', ...merdiven([['V', 12], ['s', 2], ['p', 2], ['s', 2]], 2, 'M') },
    10.3: { ad: 'Soru 10.3', ...katli(6, 2, 2, 4, 2, 6) },
    'İ10.3': { ad: 'İkiz 10.3', ...katli(15, 4, 3, 6, 2, 4) },
    10.4: { ad: 'Soru 10.4', ...odev(8, 3, 6, 6, 12, 2, 1, 4) },
    ek4: { ad: 'Ek 4', ...merdiven([['v', [6, 12], 1], ['v', [3, 15], -1]], 4) },
    ek7: { ad: 'Ek 7', ...merdiven([['V', 30], ['s', 5], ['p', 20]], 12) },
  };
  const sagdakiler = (d) => (d.sag ? d.sag.id : []);
  const kaynaklar = (d) => d.el.filter((x) => (x.tip === 'V' || x.tip === 'I') && !sagdakiler(d).includes(x.id));
  const kapa = (d, haric) => Object.fromEntries(kaynaklar(d).filter((x) => x.id !== haric).map((x) => [x.id, x.tip === 'V' ? 'tel' : 'kopuk']));
  // Kesitin sağındaki ek kaynaklar yük sökülünce birlikte çıkar
  const sokuk = (d) => Object.fromEntries(sagdakiler(d).map((id) => [id, 'yok']));

  // hal: id → 'tel' | 'kopuk' | 'yok'
  function coz(d, hal, o) {
    o = o || {};
    const dal = [];
    d.el.forEach((x) => {
      const h = hal[x.id];
      if (h === 'kopuk' || h === 'yok') return;
      if (h === 'tel') dal.push({ id: x.id, tip: 'V', u: x.u, d: 0 });
      else if (x.tip === 'R') dal.push({ id: x.id, tip: 'R', u: x.u, R: x.d });
      else dal.push({ id: x.id, tip: x.tip, u: x.u, d: x.d });
    });
    if (o.It) dal.push({ id: 'T', tip: 'I', u: ['0', 'a'], d: o.It });
    return D.dugumCoz(dal, '0');
  }
  const vocBul = (d) => coz(d, { ...sokuk(d), RL: 'yok' }).V.a;
  const rnBul = (d) => coz(d, { ...sokuk(d), ...kapa(d), RL: 'yok' }, { It: 1 }).V.a;
  const iscBul = (d) => coz(d, { ...sokuk(d), RL: 'tel' }).I.RL;
  // Tellerle birleşen noktalar: a, b ve kapalı gerilim kaynakları
  function ayniNokta(d, hal) {
    const kok = {};
    const bul = (u) => (kok[u] == null || kok[u] === u ? u : bul(kok[u]));
    d.el.forEach((x) => {
      if (hal[x.id] === 'tel') kok[bul(x.u[0])] = bul(x.u[1]);
    });
    return bul;
  }

  // ================================================================ çizim
  const etiketle = (x, y, yer, s, c, R) => {
    const u = R ? 19 : 26;
    const uh = R ? 19 : 31;
    return { sol: () => D.yazi(x - u, y, s, c, 'end'), sag: () => D.yazi(x + u, y, s, c, 'start'), ust: () => D.yazi(x, y - uh, s, c), alt: () => D.yazi(x, y + uh, s, c) }[yer]();
  };
  const uc = (x, y, ad, alt) => `<circle class="k10-uc" cx="${x}" cy="${y}" r="4.5"/>` + D.yazi(x, y + (alt ? 17 : -16), ad, 'dv-vur');
  // o.s: çözüm (akım okları) · o.uc: 'voc' | 'rn' | 'tel' | '' (yük takılı) · o.olu: devre dışı dirençler · o.halka: sorulan direnç
  function ciz(d, hal, o) {
    o = o || {};
    const s = o.s;
    const olu = o.olu || [];
    const Y = d.el.find((x) => x.id === 'RL');
    const sagVar = d.sag && hal[d.sag.id[0]] !== 'yok';
    let z = d.tel.concat(sagVar ? d.sag.tel : []).map((t) => D.tel(t)).join('');
    d.el.forEach((x) => {
      const h = hal[x.id] || 'var';
      if (h === 'yok') return;
      const mx = (x.x1 + x.x2) / 2;
      const my = (x.y1 + x.y2) / 2;
      const dik = x.x1 === x.x2;
      const by = yonu(x);
      const [dx, dy] = D.VEK[by];
      const R = x.tip === 'R';
      const yuk = x.id === 'RL';
      const sonuk = olu.includes(x.id);
      if (h === 'kopuk') {
        const a = [mx - dx * 17, my - dy * 17];
        const b = [mx + dx * 17, my + dy * 17];
        z += D.tel([[x.x1, x.y1], a]) + D.tel([b, [x.x2, x.y2]]) + [a, b].map((k) => `<circle class="k10-kop" cx="${k[0]}" cy="${k[1]}" r="4"/>`).join('');
      } else z += D.tel([[x.x1, x.y1], [x.x2, x.y2]], h === 'tel' ? (yuk ? 'k10-kisa' : 'k10-tel') : sonuk ? 'k10-sonuk' : '');
      const i = s ? s.I[x.id] : 0;
      if (s && Math.abs(i) > EPS && (h === 'var' || (yuk && h === 'tel'))) {
        const n = [[x.x1, x.y1], [x.x2, x.y2]];
        // dirençlerde ok yeterli, akan nokta yalnız telde ve yükte
        if (yuk) z += D.yuk(i > 0 ? n : n.reverse(), 10 + 34 * Math.min(1, Math.abs(i) / (o.imax || 6)));
      }
      if (o.halka === x.id) z += `<circle class="k10-halka" cx="${mx}" cy="${my}" r="33"/>`;
      if (h === 'var') z += R ? D.direnc(mx, my, { dik, cls: yuk ? 'k10-yuk' : sonuk ? 'k10-olu' : '' }) : D.kaynak(mx, my, x.tip, x.tip === 'V' ? D.ters(by) : by, { cls: o.calisan === x.id ? 'k10-cal' : '' });
      const ad = h === 'tel' ? (yuk ? '' : 'tel') : h === 'kopuk' ? 'kopuk' : `${say(x.d)} ${R ? 'kΩ' : x.tip === 'V' ? 'V' : 'mA'}`;
      if (ad) z += etiketle(mx, my, x.yer, ad, h === 'var' ? (yuk ? 'k10-yad' : sonuk ? 'k10-sad' : '') : 'k10-kad', R || h !== 'var');
      if (s && R && !yuk && h === 'var' && Math.abs(i) > EPS) {
        const y = i > 0 ? by : D.ters(by);
        const uz = (dik ? Math.abs(x.y2 - x.y1) : Math.abs(x.x2 - x.x1)) / 2;
        if (uz > 40) z += D.ok(mx - dx * (23 + (uz - 23) * 0.5), my - dy * (23 + (uz - 23) * 0.5), y, 'soluk');
      }
    });
    z += d.dug.concat(sagVar ? d.sag.dug : []).map((q) => D.dugum(...q)).join('');
    z += (d.ad3 || []).map(([t, x, y]) => D.yazi(x, y, t, 'dv-vur')).join('');
    const [x, y1, y2] = [Y.x1, Y.y1, Y.y2];
    const m = (y1 + y2) / 2;
    z += uc(x, y1, 'a') + uc(x, y2, 'b', 1);
    if (o.uc === 'voc') z += D.yazi(x, y1 + 26, '+', 'dv-pol') + D.yazi(x, y2 - 26, '−', 'dv-pol') + D.yazi(x, m, 'V_oc', 'dv-vur');
    if (o.uc === 'rn') z += D.tel([[x + 48, m], [x + 12, m]], 'k10-bak') + D.ok(x + 10, m, 'sol', 'k10-bok') + D.yazi(x + 32, m - 18, 'R_N', 'k10-kad');
    if (o.uc === 'tel') {
      const i = s ? s.I.RL : 0;
      if (Math.abs(i) > EPS) z += D.ok(x, m, i > 0 ? 'asagi' : 'yukari');
      z += D.yazi(x + 14, m - (o.telYazi ? 10 : 0), 'I_sc', 'dv-akim', 'start');
      if (o.telYazi) z += D.yazi(x + 14, m + 11, o.telYazi, 'dv-akim', 'start');
    }
    if (!o.uc && !sagVar) z += D.yazi(x + 25, m - 38, '+', 'dv-pol') + D.yazi(x + 25, m + 38, '−', 'dv-pol') + D.yazi(x + 17, m, 'V_o', 'dv-vur', 'start');
    if (!o.uc && sagVar) z += D.ok(d.ioX, 50, 'sol') + D.yazi(d.ioX, 30, 'I_o', 'dv-akim');
    return D.svg(d.sag && !sagVar ? x + 78 : d.w, d.h, z, o.ad || d.ad);
  }
  // Thevenin ve Norton eşdeğerleri. RL: null açık uç, 0 tel. i: yük akımı, v: yük gerilimi
  function yukKolu(x, RL, v, i, hiz) {
    let z = '';
    if (RL == null) z += D.yazi(x, 122, 'açık', 'k10-kad');
    else {
      z += D.tel([[x, 45], [x, 200]], RL === 0 ? 'k10-kisa' : '');
      if (Math.abs(i) > EPS) z += D.yuk(i > 0 ? [[x, 45], [x, 200]] : [[x, 200], [x, 45]], hiz(i));
      if (RL) z += D.direnc(x, 122, { dik: true, cls: 'k10-yuk' }) + D.yazi(x + 20, 122, `${say(RL)} kΩ`, 'k10-yad', 'start');
      else z += D.yazi(x + 12, 122, 'tel', 'k10-kad', 'start');
    }
    return z + uc(x, 45, 'a') + uc(x, 200, 'b', 1);
  }
  const YON_SAG = (i) => (i > 0 ? 'sag' : 'sol');
  function thevSvg(vth, r, RL, i, hiz) {
    let z = D.tel([[78, 200], [78, 45], [255, 45]]) + D.tel([[78, 200], [255, 200]]);
    if (Math.abs(i) > EPS) z += D.yuk(i > 0 ? [[255, 200], [78, 200], [78, 45], [255, 45]] : [[255, 45], [78, 45], [78, 200], [255, 200]], hiz(i));
    z += D.kaynak(78, 122, 'V', vth < 0 ? 'asagi' : 'yukari', { cls: 'k10-es' }) + D.yazi(52, 122, `${say(Math.abs(vth))} V`, 'dv-ad', 'end') + D.direnc(166, 45, { cls: 'k10-es' }) + D.yazi(166, 24, `${say(r)} kΩ`, 'dv-ad');
    return D.svg(340, 245, z + yukKolu(255, RL, 0, i, hiz), `Thevenin eşdeğeri: ${say(vth)} V ve seri ${say(r)} kΩ`);
  }
  function norSvg(isc, r, rl, i, ir, hiz, ek) {
    ek = ek || {};
    let z = D.tel([[78, 200], [78, 45], [255, 45]]) + D.tel([[78, 200], [255, 200]]);
    const olu = !ek.dur && Math.abs(ir) <= EPS;
    z += D.tel([[165, 45], [165, 200]], olu ? 'k10-sonuk' : '');
    if (!ek.dur && Math.abs(isc) > EPS) z += D.yuk(isc > 0 ? [[165, 200], [78, 200], [78, 45], [165, 45]] : [[165, 45], [78, 45], [78, 200], [165, 200]], hiz(isc));
    if (Math.abs(ir) > EPS) z += D.yuk(ir > 0 ? [[165, 45], [165, 200]] : [[165, 200], [165, 45]], hiz(ir));
    if (Math.abs(i) > EPS) z += D.yuk(i > 0 ? [[165, 45], [255, 45]] : [[255, 45], [165, 45]], hiz(i)) + D.yuk(i > 0 ? [[255, 200], [165, 200]] : [[165, 200], [255, 200]], hiz(i));
    z += D.kaynak(78, 122, 'I', isc < 0 ? 'asagi' : 'yukari', { cls: 'k10-es' }) + D.yazi(52, 122, `${say(Math.abs(isc))} mA`, 'dv-ad', 'end');
    z += D.direnc(165, 122, { dik: true, cls: olu ? 'k10-olu' : 'k10-es' }) + D.yazi(184, 122, `${say(r)} kΩ`, 'dv-ad', 'start') + D.dugum(165, 45) + D.dugum(165, 200);
    if (ek.yaz) z += D.yazi(156, 72, `${say(Math.abs(ir))} mA`, 'dv-akim k10-kc', 'end') + (Math.abs(ir) > EPS ? D.ok(165, 78, ir > 0 ? 'asagi' : 'yukari') : '') + D.yazi(214, 28, `${say(Math.abs(i))} mA`, 'dv-akim k10-kc') + (Math.abs(i) > EPS ? D.ok(214, 45, YON_SAG(i)) : '');
    return D.svg(340, 245, z + yukKolu(255, rl, 0, i, hiz), `Norton eşdeğeri: ${say(isc)} mA ve paralel ${say(r)} kΩ`);
  }

  // ================================================================ 1) iki eşdeğer yan yana
  V.reg.norKarsilastir = function (host) {
    const c = kart(host, 'Thevenin ve Norton eşdeğeri aynı yükle', 'k10');
    const st = { vth: 8, r: 2, RL: 6 };
    let son = '';
    const g = kutu(c, 'div', 'k10-cift');
    const [s1, s2] = ['Thevenin eşdeğeri', 'Norton eşdeğeri'].map((t) => {
      const b = kutu(g, 'div', 'k10-yan');
      kutu(b, 'div', 'k10-bas', t);
      return { s: sahne(b), o: kutu(b, 'div', 'k10-olc') };
    });
    const r = kutu(c, 'div', 'k1-kaylar');
    const kRL = kaydir(r, 'Yük RL', { min: 0, max: 20, step: 0.5, val: 6, yaz: (v) => (v ? say(v) + ' kΩ' : '0 (tel)') }, (v) => ayar({ RL: v }, 'RL'));
    const kV = kaydir(r, 'Thevenin gerilimi Vth', { min: -24, max: 24, step: 1, val: 8, yaz: (v) => say(v) + ' V' }, (v) => ayar({ vth: v }, 'vth'));
    const kR = kaydir(r, 'Direnç Rth = RN', { min: 0.5, max: 10, step: 0.5, val: 2, yaz: (v) => say(v) + ' kΩ' }, (v) => ayar({ r: v }, 'r'));
    const b = satir(c);
    dugme(b, 'Uçları kısa devre et', () => ayar({ RL: 0 }, 'RL'), 'primary-soft');
    dugme(b, 'Yükü sök', () => ayar({ RL: null }, 'RL'), 'primary-soft');
    dugme(b, 'RL = RN yap', () => ayar({ RL: st.r }, 'RL'), 'primary-soft');
    dugme(b, 'Kaynağı ters çevir', () => ayar({ vth: -st.vth }, 'ters'), 'primary-soft');
    const ac = canli();
    c.append(ac);
    function ayar(x, k) {
      Object.assign(st, x);
      son = k;
      kRL.set(st.RL || 0);
      kV.set(st.vth);
      kR.set(st.r);
      ciz1();
    }
    function ciz1() {
      const { vth, r: R, RL } = st;
      const acik = RL == null;
      const isc = vth / R;
      const i = acik ? 0 : vth / (R + RL);
      const v = acik ? vth : i * RL;
      const ir = v / R;
      const hiz = (q) => 8 + 34 * Math.min(1, Math.abs(q) / Math.max(Math.abs(isc), 1e-9));
      s1.s.innerHTML = thevSvg(vth, R, RL, i, hiz);
      s2.s.innerHTML = norSvg(isc, R, RL, i, ir, hiz);
      const yuk = `<b>Yük: ${say(v)} V, ${say(i)} mA</b>`;
      s1.o.innerHTML = yuk + `<span>${M('R_th')} akımı ${say(i)} mA · içeride harcanan ${say(i * i * R)} mW</span>`;
      s2.o.innerHTML = yuk + `<span>${M('R_N')} akımı ${say(ir)} mA · içeride harcanan ${say(ir * ir * R)} mW</span>`;
      let t = p(`Dönüşüm: ${M('I_N = V_th')} ÷ ${M('R_th')} = ${say(vth)} ÷ ${say(R)} ${Math.abs(isc * 100 - Math.round(isc * 100)) > 1e-6 ? '≈' : '='} <b>${say(isc)} mA</b>. Direnç iki yanda da ${say(R)} kΩ, yalnız yeri farklı.`);
      if (!vth) t += p('Kaynak 0: iki devrede de akım yok, geriye yalnız direnç kaldı. Uçlardan bakınca iki devre de aynı dirençtir.');
      else if (acik)
        t += p(`Uçlar açık. Thevenin’de akacak yol yok, ${M('R_th')} üzerinde gerilim düşmez, uçta ${say(vth)} V’un tamamı görünür. Norton’da ${say(Math.abs(isc))} mA’in tamamı ${M('R_N')}’den döner ve orada ${say(Math.abs(isc))} · ${say(R)} ≈ ${say(Math.abs(vth))} V oluşturur. Uçta aynı gerilim, ama içeride harcanan güç farklı.`);
      else if (RL === 0)
        t += p(`Uçlar telle kapalı, yük gerilimi 0. Norton’da ${M('R_N')}’nin iki ucu da aynı noktada: akımı 0, <b>devre dışı</b>. Kaynağın bütün akımı telden geçiyor. Bu akım ${M('I_sc')}’dir. Thevenin’de aynı akımı ${M('R_th')} sınırlıyor.`);
      else {
        const pay = (100 * R) / (R + RL);
        t += p(`Norton’da akım ikiye bölünüyor: yüke ${M('R_N')} ÷ (${M('R_N')} + ${M('R_L')}) = ${say(R)} ÷ ${say(R + RL)} ≈ %${say(pay, 0)} pay düşüyor, kalanı ${M('R_N')}’den dönüyor. ${RL === R ? 'Dirençler eşit, akım yarı yarıya.' : RL > R ? 'Yük daha büyük direnç, bu yüzden akımın küçük parçasını alıyor.' : 'Yük daha küçük direnç, bu yüzden akımın büyük parçasını alıyor.'}`);
      }
      const ek = {
        ters: `Gerilim kaynağının + ucu ${vth < 0 ? 'aşağıya' : 'yukarıya'} döndü. Akım kaynağının oku da onunla birlikte ${vth < 0 ? '<b>aşağı</b>' : '<b>yukarı</b>'} döndü. Yönler birlikte taşınır.`,
        vth: `Yalnız ${M('V_th')}’yi değiştirdin. ${M('I_N')} aynı oranda değişti, direnç değişmedi.`,
        r: `Yalnız direnci değiştirdin. ${M('V_th')} sabitken ${M('I_N')} ters oranda değişti: direnç büyürse kısa devre akımı küçülür.`,
      }[son];
      if (ek && vth) t += p(ek, 'k1-not');
      ac.innerHTML = t;
    }
    ciz1();
  };

  // ================================================================ 2) telin oluşması, adım adım
  const YONA = (i) => (i > 0 ? '' : ' (b’den a’ya)');
  function kareler(d) {
    const F = [];
    const sk = sokuk(d);
    const Tel = { ...sk, RL: 'tel' };
    const tam = coz(d, Tel);
    const isc = tam.I.RL;
    const nk = ayniNokta(d, Tel);
    const direncler = d.el.filter((x) => x.tip === 'R' && x.id !== 'RL');
    const olu = direncler.filter((x) => nk(x.u[0]) === nk(x.u[1]));
    const imax = Math.abs(isc) || 1;
    const s0 = coz(d, {});
    const yaz = (x) => `${say(x.d)} ${x.tip === 'R' ? 'kΩ' : x.tip === 'V' ? 'V' : 'mA'}`;
    F.push({ hal: {}, o: { s: s0, imax }, msg: d.sag ? 'Başlangıç: devre olduğu gibi. İstenen <i>I<sub>o</sub></i>, 2 kΩ’dan sola geçen akım. Kesiti onun sağına koyacağız.' : `Başlangıç: yük (${yaz(d.el.find((x) => x.id === 'RL'))}) takılı. Üzerinden ${say(s0.I.RL)} mA geçiyor, uçları arasında ${say(s0.V.a)} V var.` });
    const voc = vocBul(d);
    F.push({ hal: { ...sk, RL: 'yok' }, o: { s: coz(d, { ...sk, RL: 'yok' }), uc: 'voc', imax }, msg: `${d.sag ? 'Kesitin sağındaki her şeyi' : 'Yükü'} <b>söktük</b>. a ve b açık. Aralarında ${M('V_oc')} ≈ ${say(voc)} V var. Thevenin burada durup bu gerilimi alırdı.` });
    F.push({ hal: Tel, o: { uc: 'tel', imax }, msg: 'Norton’da uçlara <b>düz tel</b> koyuyoruz. a ile b artık aynı nokta: aralarındaki gerilim 0. b’yi 0 V sayarsan a da 0 V.' });
    F.push({
      hal: Tel,
      o: { s: tam, uc: 'tel', olu: olu.map((x) => x.id), imax },
      msg: olu.length
        ? `<b>Kim devre dışı?</b> ${olu.map(yaz).join(' ve ')} direncinin iki ucu da telin değdiği noktada. Gerilimi 0, akımı 0. Soluk çizildi. ${M('R_N')} ararken tel kalkınca <b>geri gelecek</b>.`
        : '<b>Kim devre dışı?</b> Hiçbiri. Her direncin en az bir ucu telden ayrı bir noktada. Tele doğrudan paralel direnç yok.',
    });
    const K = kaynaklar(d);
    let top = [];
    if (K.length > 1)
      K.forEach((k) => {
        const hal = { ...Tel, ...kapa(d, k.id) };
        const s = coz(d, hal);
        const ii = s.I.RL;
        const n2 = ayniNokta(d, hal);
        top.push(ii);
        F.push({
          hal,
          o: { s, uc: 'tel', calisan: k.id, olu: direncler.filter((x) => n2(x.u[0]) === n2(x.u[1])).map((x) => x.id), telYazi: say(ii) + ' mA', imax },
          msg: `<b>Yalnız ${yaz(k)} çalışıyor</b>, öbür ${K.length > 2 ? 'kaynaklar' : 'kaynak'} kapalı. Telden ${Math.abs(ii * 100 - Math.round(ii * 100)) > 1e-6 ? '≈ ' : ''}${say(Math.abs(ii))} mA geçiyor${YONA(ii)}.`,
        });
      });
    const toplam = top.length ? `Payları topla: ${top.map((x) => (x < 0 ? `(${say(x)})` : say(x))).join(' + ')} ${top.some((x) => Math.abs(x * 100 - Math.round(x * 100)) > 1e-6) ? '≈' : '='} ` : 'Tek kaynak var, bütün pay onun: ';
    F.push({ hal: Tel, o: { s: tam, uc: 'tel', olu: olu.map((x) => x.id), telYazi: say(isc) + ' mA', imax }, msg: `${toplam}<b>${M('I_sc')} = ${say(isc)} mA</b>.${isc < 0 ? ' Eksi: telin akımı b’den a’ya gidiyor.' : ''}` });
    const rn = rnBul(d);
    F.push({ hal: { ...sk, ...kapa(d), RL: 'yok' }, o: { uc: 'rn' }, msg: `Teli <b>kaldır</b>, kaynakları kapat, uçlardan bak: ${M('R_N')} ${Math.abs(rn * 100 - Math.round(rn * 100)) > 1e-6 ? '≈' : '='} <b>${say(rn)} kΩ</b>.${olu.length ? ` Devre dışı kalan ${olu.map(yaz).join(' ve ')} geri döndü ve hesaba girdi.` : ''} Kontrol: ${M('I_sc')} · ${M('R_N')} ≈ ${say(isc * rn)} V, 2. adımdaki ${M('V_oc')}.` });
    return F;
  }
  V.reg.norKisa = function (host) {
    const LIS = ['ornek', '10.1', '10.2', '10.3', '10.4', 'ek4'];
    const P = new V.Player(host, {
      views: LIS.map((k) => [k, DEV[k].ad.replace(' (sayılarla)', '')]),
      speed: 0,
      stageClass: 'k1-sahne k10-sahne',
      render(f, sure, Q) {
        if (f.k !== Q.view) return setTimeout(() => Q.load(kare(Q.view)));
        Q.stage.innerHTML = ciz(DEV[f.k], f.hal, f.o);
      },
    });
    P.card.classList.add('k1', 'k10', 'k10-oyn');
    P.card.setAttribute('role', 'group');
    P.card.setAttribute('aria-label', 'Kısa devre akımının oluşması. Sağ ve sol ok tuşları adımları gezer.');
    P.msg.setAttribute('aria-live', 'polite');
    const kare = (k) => kareler(DEV[k]).map((f) => ({ ...f, k }));
    P.load(kare('ornek'));
  };

  // ================================================================ 3) antrenman: devre dışı mı?
  const DEV3 = {
    iki: { ad: 'Uçta iki paralel direnç', ...merdiven([['V', 20], ['s', 4], ['p', 6], ['p', 12], ['i', 1]], 5) },
    mer: { ad: 'Merdiven devre (Ek 3)', ...merdiven([['V', 12], ['s', 3], ['p', 6], ['s', 2], ['i', 2], ['s', 4]], 8) },
  };
  // merdiven() kimlikleri listedeki sıradan gelir; sorular dirençlerden kurulur
  const bul3 = (k) => DEV[k] || DEV3[k];
  const direncleri = (k) => bul3(k).el.filter((x) => x.tip === 'R' && x.id !== 'RL').map((x) => [k, x.id]);
  V.reg.norDisari = function (host) {
    const c = kart(host, 'Direnç devre dışı mı, akımı var mı?', 'k10');
    c.tabIndex = 0;
    const ust = kutu(c, 'div', 'k1-bas', '<b>Halkalı dirençten akım geçer mi?</b><span class="k1-puan" aria-live="polite"></span>');
    const puan = ust.querySelector('.k1-puan');
    const s = sahne(c);
    const r = satir(c);
    const ac = canli();
    let top = 0;
    let dogru = 0;
    let soru;
    let bitti;
    let kuyruk = [];
    const bG = dugme(r, 'Akımı var (A)', () => cevap(false), 'primary-soft');
    const bD = dugme(r, 'Devre dışı (D)', () => cevap(true), 'primary-soft');
    const bS = dugme(r, 'Sıradaki', yeni, 'primary');
    r.append(el('span', 'viz-hint', 'Kutu seçiliyken A ve D tuşları da çalışır.'));
    c.append(ac);
    const kar = (a) => a.map((x) => [Math.random(), x]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
    function doldur() {
      const hep = ['ornek', '10.1', '10.2', '10.3', 'ek4', 'ek7', 'iki', 'mer'].flatMap(direncleri);
      const oluMu = ([k, id]) => {
        const d = bul3(k);
        const n = ayniNokta(d, { RL: 'tel' });
        const x = d.el.find((q) => q.id === id);
        return n(x.u[0]) === n(x.u[1]);
      };
      // devre dışı kalanlar azınlıkta: her birini iki kez koy ki sorular dengeli olsun
      const o = hep.filter(oluMu);
      return kar([...o, ...o, ...kar(hep.filter((x) => !oluMu(x))).slice(0, o.length * 2)]);
    }
    function yeni() {
      if (!kuyruk.length) kuyruk = doldur();
      let k = kuyruk.pop();
      if (soru && k[0] === soru.k && k[1] === soru.x.id && kuyruk.length) {
        kuyruk.unshift(k);
        k = kuyruk.pop();
      }
      const d = bul3(k[0]);
      soru = { k: k[0], d, x: d.el.find((q) => q.id === k[1]) };
      bitti = false;
      bG.disabled = bD.disabled = false;
      bS.disabled = true;
      s.innerHTML = ciz(d, { RL: 'tel' }, { uc: 'tel', halka: soru.x.id, ad: 'Uçları telle kapalı devre, sorulan direnç ' + say(soru.x.d) + ' kΩ' });
      ac.innerHTML = p('Direncin iki ucundan ayrı ayrı yürü. Yolda eleman görmeden kırmızı tele ulaşıyor musun? <b>İkisi de</b> ulaşıyorsa direnç devre dışıdır.');
      puan.textContent = top ? `Doğru: ${dogru} / ${top}` : '';
    }
    function cevap(a) {
      if (bitti) return;
      bitti = true;
      top++;
      const { d, x } = soru;
      const n = ayniNokta(d, { RL: 'tel' });
      const cz = coz(d, { RL: 'tel' });
      const olu = n(x.u[0]) === n(x.u[1]);
      const i = Math.abs(cz.I[x.id]);
      const ok = a === olu;
      if (ok) dogru++;
      const oluler = d.el.filter((q) => q.tip === 'R' && q.id !== 'RL' && n(q.u[0]) === n(q.u[1])).map((q) => q.id);
      s.innerHTML = ciz(d, { RL: 'tel' }, { s: cz, uc: 'tel', halka: x.id, olu: oluler, telYazi: say(cz.I.RL) + ' mA', imax: Math.abs(cz.I.RL) });
      let t = p(ok ? 'Doğru' : 'Yanlış', 'k1-hukum ' + (ok ? 'ak' : 'pa'));
      const nerede = (u) => (n(u) === n('a') ? 'telin noktasında (0 V)' : `ayrı bir noktada (${say(cz.V[u])} V)`);
      if (olu) t += p(`${say(x.d)} kΩ’un bir ucu a’da, öbür ucu b’de. İkisi de kırmızı telin değdiği nokta. Gerilimi 0, akımı 0 ÷ ${say(x.d)} = 0 mA. <b>Devre dışı.</b>`) + p(`${M('R_N')} ararken tel kalkar, bu direnç geri gelir. Silme!`, 'k1-not');
      else if (i < EPS) t += p(`Zor soru. Direncin uçları <b>ayrı</b> noktalar, yani tel onu devre dışı bırakmıyor. Yine de akımı 0, çünkü iki ucu bu sayılarla rastlantıyla aynı gerilimde (${say(cz.V[x.u[0]])} V). Kaynak değeri değişse akım geçerdi. Bu yüzden “devre dışı” demiyoruz.`);
      else t += p(`Bir ucu ${nerede(x.u[0])}, öbür ucu ${nerede(x.u[1])}. Arada gerilim var, akım geçer: ${say(Math.abs(cz.V[x.u[0]] - cz.V[x.u[1]]))} ÷ ${say(x.d)} ${Math.abs(i * 100 - Math.round(i * 100)) > 1e-6 ? '≈' : '='} <b>${say(i)} mA</b>.`);
      ac.innerHTML = t;
      puan.textContent = `Doğru: ${dogru} / ${top}`;
      bG.disabled = bD.disabled = true;
      bS.disabled = false;
      if (r.contains(document.activeElement) || document.activeElement === document.body) bS.focus({ preventScroll: true });
    }
    c.addEventListener('keydown', (ev) => {
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      const k = ev.key.toLowerCase();
      if ((k === 'a' || k === 'd') && !bitti) cevap(k === 'd');
      else if (ev.target === c && (ev.key === 'Enter' || ev.key === 'ArrowRight') && bitti) yeni();
      else return;
      ev.preventDefault();
    });
    yeni();
  };

  // ================================================================ 4) dört kutuyu doldur
  // hata: [sayı, neden]
  const ADIM = {
    ornek: { isc: [[8, 'Bu, açık devre gerilimi. Tel konunca telin <b>akımı</b> aranır.'], [2, 'Tel konunca 6 kΩ devre dışı kalır. Akımı yalnız 3 kΩ sınırlar.'], [12 / 9, '3 kΩ ile 6 kΩ’u seri saydın. Tel varken 6 kΩ’dan akım geçmez.']], rn: [[3, 'Tel kalktı, 6 kΩ geri geldi. 12 V’un yeri tel olunca 3 kΩ ile 6 kΩ paralel.'], [9, 'Seri topladın. Uçlardan bakınca ikisi de a ile b arasında: paralel.']], ip: ['Tel, 6 kΩ’un iki ucunu birleştiriyor. 12 V’un tamamı 3 kΩ’un üzerinde.', '12 V’un yerine tel koy. 3 kΩ ile 6 kΩ a ile b arasında yan yana.'], c: ['12 ÷ 3 = 4 mA', '3 · 6 ÷ 9 = 2 kΩ'] },
    10.1: { isc: [[1, 'Bu yalnız 3 V’un payı. 2 mA’lik kaynağın akımı da telden geçer.'], [2, 'Bu yalnız akım kaynağının payı. 3 V da sol koldan akım sürer.'], [-1, 'Yönlere bak: 3 V’un + ucu a’da. Sürdüğü akım da a’ya gelir, 2 mA ile toplanır.'], [9, 'Bu, açık devre gerilimi. Tel konunca akım aranır.']], rn: [[2, '1 kΩ’u unuttun. a’dan b’ye giden tek yol iki dirençten de geçiyor.'], [2 / 3, 'İki direnç paralel değil. Aralarında yan yol yok, seri.']], ip: ['X noktası −3 V’ta. Sol koldan gelen akımı bul, 2 mA ile topla.', '2 mA kopuk, 3 V tel. Kalan tek yol seri iki direnç.'], c: ['3 ÷ 3 + 2 = 3 mA', '2 + 1 = 3 kΩ'] },
    'İ10.1': { isc: [[2, 'Bu yalnız 8 V’un payı. 3 mA de telden geçer.'], [3, 'Bu yalnız akım kaynağının payı. 8 V da sol koldan 8 ÷ 4 mA sürer.'], [1, 'Payları çıkardın. 8 V’un + ucu a tarafında, iki akım da a’ya gelir.'], [20, 'Bu, açık devre gerilimi.']], rn: [[2, 'Dirençlerden birini unuttun. İkisi seri.'], [1, 'Paralel aldın. Yan yol yok, ikisi seri.']], ip: ['X, −8 V’ta. Sol kol 4 kΩ.', 'İki direnç seri.'], c: ['8 ÷ 4 + 3 = 5 mA', '2 + 2 = 4 kΩ'] },
    10.2: { isc: [[4, 'Kaynağın toplam akımı. M’de ikiye bölünür, tele yarısı gider.', 0], [3, 'Ortadaki 2 kΩ’u devre dışı saydın. Üst ucu M, a değil. Tel ona doğrudan paralel değil.'], [6, 'Bu ya V_oc ya da iki direnci birden atmanın sonucu. Tel yalnız a ile b’yi birleştirir.']], rn: [[4, 'Ortadaki 2 kΩ’u unuttun.'], [6, 'Üçünü seri topladın. Soldaki ile ortadaki, M ile alt hat arasında paralel.'], [2, 'Sağdaki 2 kΩ uçların yolu üstünde, seri kalır: (2 ∥ 2) + 2.']], ip: ['Kaynak 2 + (2 ∥ 2) = 3 kΩ görür. Toplam akım 4 mA. M’de ikiye bölünür.', '12 V tel: soldaki ile ortadaki paralel, sağdaki seri.'], c: ['12 ÷ 3 = 4 mA, yarısı: 4 ÷ 2 = 2 mA', '2 · 2 ÷ 4 + 2 = 3 kΩ'] },
    10.3: { isc: [[2, 'Bu yalnız 2 mA’in payı. 6 V da telden akım geçirir.'], [1.2, 'Bu yalnız 6 V’un payı. 2 mA’in tamamı da telden döner.'], [3.8, 'Bu üst sol gözün akımı (I1). Telin gözünün akımını istiyoruz.'], [32 / 3, 'Bu, açık devre gerilimi.']], rn: [[8, 'Üçünü seri topladın. 6 V’un yeri tel: 4 kΩ ile yatay 2 kΩ paralel.'], [4 / 3, 'Alttaki 2 kΩ’u unuttun, o seri.']], ip: ['İki denklem: 6·I1 − 4·Isc = 10 ve −4·I1 + 6·Isc = 4. İlkini 2, ikincisini 3 ile çarpıp topla.', '(4 ∥ 2) + 2. Kesir yazabilirsin: 10/3.'], c: ['32 ÷ 10 = 3,2 mA', '4 · 2 ÷ 6 + 2 = 10 ÷ 3 ≈ 3,33 kΩ'] },
    'İ10.3': { isc: [[4, 'Bu yalnız 4 mA’in payı. 15 V da telden akım geçirir.'], [2.5, 'Bu yalnız 15 V’un payı. 4 mA’in tamamı da telden döner.'], [22 / 3, 'Bu üst sol gözün akımı (I1). Telin gözünün akımını istiyoruz.'], [26, 'Bu, açık devre gerilimi.']], rn: [[11, 'Üçünü seri topladın. 3 kΩ ile 6 kΩ paralel.'], [2, 'Alttaki 2 kΩ’u unuttun, o seri.']], ip: ['3·I1 − 2·Isc = 9 ve −3·I1 + 4·Isc = 4. Taraf tarafa topla.', '(3 ∥ 6) + 2.'], c: ['13 ÷ 2 = 6,5 mA', '3 · 6 ÷ 9 + 2 = 4 kΩ'] },
    ek4: { isc: [[7, 'Akımları topladın. 15 V ters bağlı, akımı a’dan aşağı çeker.'], [3, 'Büyüklük doğru, yön ters. 5 mA’lik kol a’dan çekiyor, 2 mA’lik kol a’ya basıyor: 2 − 5.'], [2, 'Yalnız 12 V’un payı. 15 V’luk kol da telden akım geçirir.'], [-5, 'Yalnız 15 V’un payı. 12 V’luk kol a’ya akım basar.']], rn: [[9, 'Seri topladın. İki kol da a ile b arasında: paralel.']], ip: ['Tel iki kolu ayırır. 12 ÷ 6 yukarı, 15 ÷ 3 aşağı.', 'İki kaynak da tel: 6 ∥ 3.'], c: ['12 ÷ 6 − 15 ÷ 3 = −3 mA', '6 · 3 ÷ 9 = 2 kΩ'] },
    ek7: { isc: [[24 / 20, 'Bu, uçlar açıkken 20 kΩ’dan geçen akım. Tel varken 20 kΩ devre dışı.'], [24, 'Bu, açık devre gerilimi.'], [7.5, 'Tel varken 20 kΩ devre dışı. Akımı yalnız 5 kΩ sınırlar.']], rn: [[5, 'Tel kalktı, 20 kΩ geri geldi. 5 ∥ 20.'], [25, 'Seri topladın. İkisi de a ile b arasında: paralel.']], ip: ['20 kΩ’un iki ucu da telde.', '5 ∥ 20.'], c: ['30 ÷ 5 = 6 mA', '5 · 20 ÷ 25 = 4 kΩ'] },
  };
  // "10/3", "3,2", "-1" → sayı
  const oku = (t) => {
    const m = t.trim().replace(/−/g, '-').replace(/,/g, '.').replace(/\s+/g, '').match(/^(-?\d*\.?\d+)(?:\/(\d*\.?\d+))?$/);
    return m ? +m[1] / (m[2] ? +m[2] : 1) : NaN;
  };
  const yakin = (a, b) => Math.abs(a - b) <= Math.max(0.006, Math.abs(b) * 0.004);
  V.reg.norAdim = function (host) {
    const c = kart(host, 'Norton adımlarını kendin yürüt', 'k10');
    let k = 'ornek';
    let adim = 0;
    let deneme = 0;
    secim(c, 'Soru', Object.keys(ADIM).sort((a, b) => ['ornek', '10.1', 'İ10.1', '10.2', '10.3', 'İ10.3', 'ek4', 'ek7'].indexOf(a) - ['ornek', '10.1', 'İ10.1', '10.2', '10.3', 'İ10.3', 'ek4', 'ek7'].indexOf(b)).map((x) => [x, DEV[x].ad.replace(' (sayılarla)', '')]), k, (x) => {
      k = x;
      basla();
    });
    const g = kutu(c, 'div', 'k10-ikili');
    const s = sahne(g);
    const f = kutu(g, 'div', 'k10-form');
    const AD = [['I_sc', 'mA'], ['R_N', 'kΩ'], ['I_o', 'mA'], ['V_o', 'V']];
    const G = AD.map(([ad, bir], j) => {
      const l = kutu(f, 'label', 'k10-gir', `<span>${j + 1}. ${M(ad)}</span>`);
      const i = kutu(l, 'input', 'viz-in');
      i.type = 'text';
      i.inputMode = 'text';
      i.autocomplete = 'off';
      i.setAttribute('aria-label', `${ad.replace('_', ' ')}, ${bir}`);
      kutu(l, 'span', '', bir);
      i.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          bak();
        }
      });
      return i;
    });
    const r = satir(c);
    const bB = dugme(r, 'Kontrol et', bak, 'primary');
    const bI = dugme(r, 'İpucu', () => (ac.innerHTML = p(ipucu(), 'k1-not')), 'primary-soft');
    const bG = dugme(r, 'Cevabı göster', () => dogrula(true), 'primary-soft');
    dugme(r, 'Baştan', () => basla(), '');
    const ac = canli();
    c.append(ac);
    const deg = () => {
      const d = DEV[k];
      const isc = iscBul(d);
      const rn = rnBul(d);
      const RL = d.el.find((x) => x.id === 'RL').d;
      const io = (isc * rn) / (rn + RL);
      return { d, isc, rn, RL, io, hepsi: [isc, rn, io, io * RL] };
    };
    const NE = ['Uçlarda tel var. Telden <b>a’dan b’ye</b> geçen akımı bul.', 'Tel kalktı, uçlar açık, kaynaklar kapalı. Uçlardan görülen direnci bul.', 'Yük geri takıldı. Akım iki direnç arasında bölünüyor. Yükün akımını bul.', 'Son adım: yük gerilimi.'];
    const ipucu = () => {
      const { isc, rn, RL, io } = deg();
      return adim < 2 ? ADIM[k].ip[adim] : adim === 2 ? `Üstte karşıdaki direnç: ${say(isc)} · ${say(rn)} ÷ (${say(rn)} + ${say(RL)})` : `${M('V_o = I_o · R_L')} : ${say(io)} · ${say(RL)}`;
    };
    const cozum = (j) => {
      const { isc, rn, RL, io } = deg();
      const es = (v) => (Math.abs(v * 100 - Math.round(v * 100)) > 1e-6 ? '≈' : '=');
      return [`${M('I_sc')}: ${ADIM[k].c[0]}`, `${M('R_N')}: ${ADIM[k].c[1]}`, `${M('I_o')}: ${say(isc)} · ${say(rn)} ÷ ${say(rn + RL)} ${es(io) === '=' && es(rn) === '=' ? '=' : '≈'} ${say(io)} mA`, `${M('V_o')}: ${say(io)} · ${say(RL)} ${es(io)} ${say(io * RL)} V`][j];
    };
    function sekil() {
      const { d, isc, rn, RL, io } = deg();
      if (adim === 0) s.innerHTML = ciz(d, { RL: 'tel' }, { uc: 'tel' });
      else if (adim === 1) s.innerHTML = ciz(d, { ...kapa(d), RL: 'yok' }, { uc: 'rn' });
      else s.innerHTML = norSvg(isc, rn, RL, adim > 2 ? io : 0, adim > 2 ? isc - io : 0, () => 14, adim > 2 ? { yaz: 1 } : { dur: 1 });
      G.forEach((i, j) => {
        i.disabled = j !== adim;
        i.parentElement.classList.toggle('simdi', j === adim);
        i.parentElement.classList.toggle('tamam', j < adim);
      });
      bB.disabled = bI.disabled = bG.disabled = adim > 3;
    }
    function basla() {
      adim = deneme = 0;
      G.forEach((i) => (i.value = ''));
      sekil();
      ac.innerHTML = p(NE[0]) + p('Kesir de yazabilirsin: 10/3. İki basamak yeter.', 'k1-kck');
    }
    function dogrula(goster) {
      if (adim > 3) return;
      const v = deg().hepsi[adim];
      G[adim].value = say(v);
      const t = p((goster ? '' : '<b>Doğru.</b> ') + cozum(adim));
      const odakta = f.contains(document.activeElement) || r.contains(document.activeElement);
      adim++;
      deneme = 0;
      sekil();
      const { isc, rn } = deg();
      ac.innerHTML = t + (adim < 4 ? p(NE[adim]) : p(`Bitti. Thevenin ile kontrol: ${M('V_oc')} ≈ ${say(isc * rn)} V, seri ${say(rn)} kΩ. Aynı yükle aynı ${M('V_o')} çıkar.`, 'k1-not'));
      if (odakta && adim < 4) G[adim].focus({ preventScroll: true });
    }
    function bak() {
      if (adim > 3) return;
      const { hepsi, isc, rn, RL, io } = deg();
      const x = oku(G[adim].value);
      if (isNaN(x)) return void (ac.innerHTML = p('Önce bir sayı yaz. Örnek: 3,2 ya da 10/3.', 'k1-not'));
      if (yakin(x, hepsi[adim])) return dogrula(false);
      deneme++;
      const L = adim === 0 ? ADIM[k].isc : adim === 1 ? ADIM[k].rn : adim === 2 ? [[(isc * RL) / (rn + RL), `Bu, ${M('R_N')}’nin akımı. Akım bölmede üstte yük değil, <b>karşıdaki</b> direnç durur.`], [isc, 'Bu telin akımı. Yük takılınca bir bölümü R<sub>N</sub>’den döner.'], [(isc * rn) / RL, `${M('V_oc')}’yi yalnız yüke böldün. ${M('R_N')} de hesaba girmeli.`]] : [[isc * rn, `Bu ${M('V_oc')}. Yük takılıyken gerilim daha düşük.`], [io * rn, 'Akımı yanlış dirençle çarptın. Yükün akımı, yükün direnciyle çarpılır.'], [isc * RL, `${M('I_sc')} yükten geçmiyor. Yükün akımı ${M('I_o')}.`]];
      const h = L.find((q) => yakin(x, q[0]));
      ac.innerHTML = p('Yanlış', 'k1-hukum pa') + p(h ? h[1] : yakin(-x, hepsi[adim]) ? 'Büyüklük doğru, işaret ters. Telin okunu a’dan b’ye al.' : 'Bu sayı bilinen bir yanlıştan gelmiyor. Şekle bir daha bak.') + (deneme > 1 || !h ? p('İpucu: ' + ipucu(), 'k1-not') : '');
    }
    basla();
  };
  V.konu10 = { ciz, norSvg, thevSvg, kapa, DEV, DEV3, ADIM, vocBul, rnBul, iscBul, coz, kareler, sokuk, direncleri };
})();

/* Konu 11 arayüzleri: gucEgri, gucDortgen, gucAdim, gucVerim. Birimler V, kΩ, mA, mW */
(function () {
  'use strict';
  const V = window.BZV;
  const D = V.D;
  const el = V.el;
  const say = D.say;
  const sinirla = (x, a, b) => Math.max(a, Math.min(b, x));
  const yakin = (a, b, t) => Math.abs(a - b) <= (t || 1e-9) * Math.max(1, Math.abs(b));

  // ------------------------------------------------ hesap (dogrula/konu11.py bunları da sınar)
  const guc = (v, rth, rl) => {
    if (!isFinite(rl)) return { I: 0, VL: v, P: 0, Pk: 0, eta: 1 };
    const I = v / (rth + rl);
    return { I, VL: I * rl, P: I * I * rl, Pk: v * I, eta: rl / (rth + rl) };
  };
  // Üçte birleri kesir yazar: 0,333… → 1/3
  const kes = (x) => (yakin(x * 100, Math.round(x * 100)) || !yakin(x * 3, Math.round(x * 3)) ? say(x) : say(Math.round(x * 3)) + '/3');
  // Köprü yük: i ↑ (alt→A), r1 A–B, r2 B–C, r3 B–alt, v C–alt (+ üstte; eksi ise − üstte)
  const kopru = (d) => {
    const rth = d.r1 + (d.r2 * d.r3) / (d.r2 + d.r3);
    const i2 = (d.r3 * d.i - d.v) / (d.r2 + d.r3);
    const voc = d.r1 * d.i + d.r2 * i2;
    return { rth, i2, voc, p: (voc * voc) / (4 * rth) };
  };

  // ------------------------------------------------ çizim
  // Eşdeğer devre. s: {v, rth, rl, I}; ad: gösterilecek etiketler
  function esdeger(s, ad) {
    const I = s.I;
    const yol = [[60, 180], [60, 50], [290, 50], [290, 180], [60, 180]];
    let o = D.tel(yol) + D.yuk(yol, I > 1e-9 && !D.azalt() ? 10 + sinirla(s.hiz == null ? I * 14 : s.hiz, 4, 70) : 0);
    o += D.kaynak(60, 115, 'V', 'yukari', { cls: 'dolu' }) + D.yazi(34, 115, ad.v, '', 'end');
    o += D.direnc(140, 50, { cls: 'k11-ic' }) + D.yazi(140, 24, ad.rth, 'k11-icad');
    if (s.rl === 0) o += D.tel([[290, 80], [290, 150]], 'k11-kisa');
    else if (!isFinite(s.rl)) o += `<rect class="k11-bos" x="280" y="88" width="20" height="54"/>` + D.tel([[284, 88], [296, 88]]) + D.tel([[284, 142], [296, 142]]);
    else o += D.direnc(290, 115, { dik: true, cls: 'k11-yuk' });
    o += D.yazi(312, 106, ad.rl, 'k11-yad', 'start') + (ad.rl2 ? D.yazi(312, 126, ad.rl2, '', 'start') : '');
    o += `<circle class="k11-uc" cx="230" cy="50" r="4"/><circle class="k11-uc" cx="230" cy="180" r="4"/>`;
    if (I > 1e-9) o += D.ok(190, 50, 'sag');
    o += D.yazi(200, 74, 'I = ' + say(I) + ' mA', 'dv-akim');
    if (s.VL != null) o += D.yazi(270, 74, '+', 'dv-pol') + D.yazi(270, 158, '−', 'dv-pol') + D.yazi(258, 116, say(s.VL) + ' V', '', 'end');
    return D.svg(390, 200, o, `Eşdeğer devre: ${ad.v} kaynak, ${ad.rth} seri direnç, ${ad.rl} ${ad.rl2 || ''}; akım ${say(I)} mA`);
  }
  // Basit eksen takımı. x, y: {max, isaret: [], ad}
  function eksen(o) {
    const [L, T, W, H] = [44, 26, 316, 190];
    const X = (x) => L + (W * x) / o.x.max;
    const Y = (y) => T + H - (H * y) / o.y.max;
    let s = '';
    o.y.isaret.forEach((y) => (s += `<line class="dv-iz" x1="${L}" x2="${L + W}" y1="${Y(y)}" y2="${Y(y)}"/>` + D.yazi(L - 7, Y(y), say(y), 'dv-k', 'end')));
    o.x.isaret.forEach((x) => (s += `<line class="dv-iz" y1="${T}" y2="${T + H}" x1="${X(x)}" x2="${X(x)}"/>` + D.yazi(X(x), T + H + 14, say(x), 'dv-k')));
    s += `<path class="k11-eks" d="M${L},${T - 6} V${T + H} H${L + W + 6}"/>`;
    s += D.yazi(L + W, T + H + 32, o.x.ad, 'dv-k', 'end') + D.yazi(L - 30, 9, o.y.ad, 'dv-k', 'start');
    return {
      X, Y, L, T, W, H, s,
      egri(f, cls, a, b) {
        const n = 160;
        const p = [];
        for (let i = 0; i <= n; i++) {
          const x = (a || 0) + (((b == null ? o.x.max : b) - (a || 0)) * i) / n;
          p.push(X(x).toFixed(1) + ',' + Y(f(x)).toFixed(1));
        }
        return `<polyline class="dv-egri ${cls || ''}" points="${p.join(' ')}"/>`;
      },
      nokta: (x, y, cls) => `<circle class="k11-nok ${cls || ''}" cx="${X(x)}" cy="${Y(y)}" r="6.5"/>`,
      dik: (x, cls) => `<line class="dv-imlec ${cls || ''}" x1="${X(x)}" x2="${X(x)}" y1="${T}" y2="${T + H}"/>`,
    };
  }
  const cubuk = (ad, x, mx, yz, cls) => `<div class="k1-cs"><span>${ad}</span><div class="k1-ct"><i class="${cls}" style="width:${(100 * sinirla(x / mx, 0, 1)).toFixed(1)}%"></i></div><b>${yz}</b></div>`;
  const cift = (c) => {
    const g = el('div', 'k11-cift');
    const a = el('div', 'viz-stage k1-sahne');
    const b = el('div', 'viz-stage k1-sahne');
    g.append(a, b);
    c.append(g);
    return [a, b];
  };

  // ================================================================ 1) RL'yi ayarla, tepeyi bul
  V.reg.gucEgri = function (host) {
    const c = D.kart(host, 'Yük direncine göre güç eğrisi', 'k11');
    const VT = 12;
    let rth = 3;
    let rl = 1;
    D.secim(c, 'Devrenin iç direnci', [['2', 'Rth = 2 kΩ'], ['3', 'Rth = 3 kΩ'], ['6', 'Rth = 6 kΩ']], '3', (k) => {
      rth = +k;
      ciz();
    });
    const [sol, sag] = cift(c);
    const cub = el('div', 'k1-cub');
    const kay = el('div', 'k1-kaylar tek');
    const ac = D.canli();
    ac.classList.add('k11-ac');
    const r = el('div', 'viz-row k1-sat');
    c.append(kay, cub, ac, r);
    const ayar = (x) => {
      rl = x;
      if (isFinite(x)) k.set(x);
      else k.el.querySelector('output').textContent = '∞ (hiçbir şey takılı değil)';
      ciz();
    };
    const k = D.kaydir(kay, 'Yük direnci RL', { min: 0, max: 18, step: 0.5, val: 1, yaz: (v) => say(v) + ' kΩ' }, (v) => {
      rl = v;
      ciz();
    });
    D.dugme(r, 'Kısa devre (RL = 0)', () => ayar(0));
    D.dugme(r, 'Tepeye git (RL = Rth)', () => ayar(rth), 'primary-soft');
    D.dugme(r, 'Aynı gücü çeken öbür yük', () => {
      if (!isFinite(rl) || rl === 0) return ayar(rl === 0 ? Infinity : 0);
      const e = (rth * rth) / rl;
      if (e > 18 || !yakin(e * 2, Math.round(e * 2), 1e-6)) return ac.append(el('p', 'k1-not', `Öbür yük ${say(rth)}² ÷ ${say(rl)} = ${say(e)} kΩ. Kaydırıcı bu değere gelemiyor, ama çektiği güç yine ${say(guc(VT, rth, e).P)} mW.`));
      const onceki = rl;
      ayar(e);
      if (!yakin(e, onceki)) ac.append(el('p', 'k1-not', `${say(onceki)} · ${say(e)} = ${say(onceki * e)} = ${say(rth)}². Çarpımı R<sub>th</sub>² olan iki yük aynı gücü çeker.`));
    });
    D.dugme(r, 'Açık devre (RL = ∞)', () => ayar(Infinity));
    function ciz() {
      const g = guc(VT, rth, rl);
      const pm = (VT * VT) / 4 / rth;
      const ac1 = !isFinite(rl);
      const kisa = rl === 0;
      const tepe = yakin(rl, rth);
      sol.innerHTML = esdeger({ rl, ...g }, { v: VT + ' V', rth: `R_th = ${say(rth)} kΩ`, rl: 'R_L', rl2: ac1 ? '∞' : say(rl) + ' kΩ' });
      const ym = rth === 2 ? 20 : rth === 3 ? 15 : 8;
      const e = eksen({ x: { max: 18, isaret: [0, 3, 6, 9, 12, 15, 18], ad: 'R_L (kΩ)' }, y: { max: ym, isaret: [0, 1, 2, 3, 4].map((i) => (ym * i) / 4), ad: 'P_L (mW)' } });
      const x = ac1 ? 18 : rl;
      let o = e.s + e.dik(rth, 'k11-tep') + e.egri((q) => guc(VT, rth, q).P);
      o += D.yazi(e.X(rth) + 7, e.T + 6, `R_L = R_th = ${say(rth)}`, 'k11-tad', 'start');
      if (!ac1) o += `<line class="dv-imlec" x1="${e.X(x)}" x2="${e.X(x)}" y1="${e.Y(g.P)}" y2="${e.Y(0)}"/>` + e.nokta(x, g.P, tepe ? 'tepe' : '');
      sag.innerHTML = D.svg(390, 256, o, `Güç eğrisi. Tepe ${say(rth)} kilo ohmda, ${say(pm)} mW. Şu an ${ac1 ? 'açık devre' : say(rl) + ' kilo ohm'}, ${say(g.P)} mW`);
      cub.innerHTML = cubuk('Akım', g.I, VT / rth, say(g.I) + ' mA', 'gir') + cubuk('Gerilim', g.VL, VT, say(g.VL) + ' V', 'cik') + cubuk('Güç', g.P, pm, say(g.P) + ' mW', 'ak');
      const hs = ac1 || kisa ? '' : `<p class="k1-h">I = 12 ÷ (${say(rth)} + ${say(rl)}) = ${say(g.I)} mA, P<sub>L</sub> = I² · R<sub>L</sub> = <b>${say(g.P)} mW</b></p>`;
      let t;
      if (kisa) t = ['Güç sıfır', `Yük düz tel. Akım en büyük (${say(g.I)} mA) ama telin iki ucu arasında gerilim yok: ${say(g.I)} · 0 = 0 mW.`];
      else if (ac1) t = ['Güç sıfır', 'Uçlar boşta. Gerilim en büyük (12 V) ama akım geçmiyor: 12 · 0 = 0 mW.'];
      else if (tepe) t = ['Tepedesin', `R<sub>L</sub> = R<sub>th</sub>. İki eşit direnç gerilimi yarı yarıya paylaştı: yükte 6 V. Akım da kısa devre akımının yarısı. Yükü hangi yöne değiştirsen güç düşer.`];
      else if (rl < rth) t = ['Tepenin solundasın', `Akım büyük ama yükün gerilimi küçük (${say(g.VL)} V). R<sub>L</sub>'yi <b>büyütürsen</b> gerilimin artışı, akımın azalışından baskın çıkar ve güç artar.`];
      else t = ['Tepenin sağındasın', `Gerilim büyük ama akım küçük (${say(g.I)} mA). R<sub>L</sub>'yi <b>küçültürsen</b> akımın artışı, gerilimin azalışından baskın çıkar ve güç artar.`];
      ac.innerHTML = `<p class="k1-hukum ${tepe ? 'ak' : ''}">${t[0]}: P<sub>max</sub>'ın %${say((100 * g.P) / pm, 0)}'${ek((100 * g.P) / pm)}</p>${hs}<p>${t[1]}</p>`;
    }
    ciz();
  };
  // Yüzde sayısına iyelik eki: 100'ü, 75'i, 89'u
  function ek(x) {
    const n = Math.round(x);
    if (n === 100) return 'ü';
    const b = n % 10;
    if (n === 0) return 'ı';
    if (b === 0) return { 10: 'u', 20: 'si', 30: 'u', 40: 'ı', 50: 'si', 60: 'ı', 70: 'i', 80: 'i', 90: 'ı' }[n];
    return ['', 'i', 'si', 'ü', 'ü', 'i', 'sı', 'si', 'i', 'u'][b];
  }

  // ================================================================ 2) güç = dikdörtgenin alanı
  V.reg.gucDortgen = function (host) {
    const c = D.kart(host, 'Güç, gerilim akım doğrusunun altındaki dikdörtgenin alanıdır', 'k11');
    let I = 1;
    const g = el('div', 'k1-iki');
    const sol = el('div', 'viz-stage k1-sahne');
    const ac = D.canli();
    g.append(sol, ac);
    const kay = el('div', 'k1-kaylar tek');
    const r = el('div', 'viz-row k1-sat');
    c.append(g, kay, r);
    const k = D.kaydir(kay, 'Yükün akımı', { min: 0, max: 4, step: 0.1, val: 1, yaz: (v) => say(v) + ' mA' }, (v) => {
      I = v;
      ciz();
    });
    const git = (x) => {
      I = x;
      k.set(x);
      ciz();
    };
    D.dugme(r, 'Dar ve yüksek (1 mA)', () => git(1));
    D.dugme(r, 'Ortada (2 mA)', () => git(2), 'primary-soft');
    D.dugme(r, 'Geniş ve basık (3 mA)', () => git(3));
    function ciz() {
      const v = 12 - 3 * I;
      const p = v * I;
      const ik = 4 - I;
      const orta = yakin(I, 2);
      const e = eksen({ x: { max: 4.4, isaret: [0, 1, 2, 3, 4], ad: 'I (mA)' }, y: { max: 13, isaret: [0, 3, 6, 9, 12], ad: 'V_L (V)' } });
      const kutu = (i, cls) => `<rect class="${cls}" x="${e.X(0)}" y="${e.Y(12 - 3 * i)}" width="${e.X(i) - e.X(0)}" height="${e.Y(0) - e.Y(12 - 3 * i)}"/>`;
      let o = e.s;
      if (!orta) o += kutu(ik, 'k11-dik iz');
      o += kutu(I, 'k11-dik' + (orta ? ' tepe' : '')) + e.egri((x) => 12 - 3 * x, '', 0, 4) + e.nokta(I, v, orta ? 'tepe' : '');
      if (p > 4.5) o += D.yazi((e.X(0) + e.X(I)) / 2, (e.Y(0) + e.Y(v)) / 2, say(p) + ' mW', 'k11-alan');
      o += D.yazi(e.X(0.12), e.Y(12) - 9, '12 V: uçlar açık', 'dv-k', 'start') + D.yazi(e.X(4.38), e.Y(2.7), 'kısa devre', 'dv-k', 'end');
      sol.innerHTML = D.svg(390, 256, o, `Yük doğrusu: gerilim ${say(v)} V, akım ${say(I)} mA, alan ${say(p)} mW`);
      const rl = I ? v / I : Infinity;
      const yan = orta
        ? 'Akım, kısa devre akımının (4 mA) tam yarısı. Gerilim, açık devre geriliminin (12 V) tam yarısı. Alan en büyük. Bu noktada R<sub>L</sub> = 6 ÷ 2 = 3 kΩ = R<sub>th</sub>.'
        : !I
          ? 'Akım yok, dikdörtgenin genişliği sıfır. Uçlar açık.'
          : yakin(I, 4)
            ? 'Gerilim yok, dikdörtgenin yüksekliği sıfır. Uçlar kısa devre.'
            : `${I < 2 ? 'Dikdörtgen yüksek ama dar. Akımı <b>artır</b>: genişlikten kazandığın, yükseklikten kaybettiğinden fazla.' : 'Dikdörtgen geniş ama basık. Akımı <b>azalt</b>: yükseklikten kazandığın, genişlikten kaybettiğinden fazla.'} Kesik çizgili dikdörtgen ${say(ik)} mA'deki eşidir, alanı aynı: ${say(12 - 3 * ik)} · ${say(ik)} = ${say(p)} mW. İkisi 2 mA'nin iki yanında aynı uzaklıkta.`;
      ac.innerHTML =
        `<p class="k1-hukum ${orta ? 'ak' : ''}">${orta ? 'En büyük alan: 12 mW' : 'Alan: ' + say(p) + ' mW'}</p>` +
        `<p class="k1-h">V<sub>L</sub> = 12 − 3 · ${say(I)} = ${say(v)} V<br>P<sub>L</sub> = ${say(v)} · ${say(I)} = <b>${say(p)} mW</b><br>R<sub>L</sub> = V<sub>L</sub> ÷ I = ${isFinite(rl) ? say(rl) + ' kΩ' : '∞'}</p><p>${yan}</p>`;
    }
    ciz();
  };

  // ================================================================ 3) köprü yük: adım adım
  const SORU = {
    s: { ad: 'Soru 11.1', i: 2, r1: 4, r2: 6, r3: 3, v: 3 },
    p: { ad: '3 V ters çevrilmiş', i: 2, r1: 4, r2: 6, r3: 3, v: -3 },
    t: { ad: 'İkiz 11.1', i: 4, r1: 2, r2: 3, r3: 6, v: 6 },
  };
  // I2 ve Rth tam sayı çıkan rastgele devre
  function rastgele() {
    const R = (a) => a[Math.floor(Math.random() * a.length)];
    for (let n = 0; n < 500; n++) {
      const [r2, r3] = R([[6, 3], [3, 6], [6, 12], [12, 6], [4, 12], [12, 4], [4, 4], [6, 6], [2, 2]]);
      const d = { ad: 'Rastgele', i: R([1, 2, 3, 4, 5, 6]), r1: R([1, 2, 3, 4, 5, 6]), r2, r3, v: R([-12, -9, -6, -3, 3, 6, 9, 12]) };
      const c = kopru(d);
      if (c.voc > 0 && c.voc <= 40 && c.i2 !== 0 && yakin(c.i2, Math.round(c.i2))) return d;
    }
    return { ...SORU.s, ad: 'Rastgele' };
  }
  // Sık hataların verdiği sayılar: [değer, açıklama]
  function tuzak(d, adim) {
    const c = kopru(d);
    const ii = (d.r3 * d.i + d.v) / (d.r2 + d.r3);
    if (adim === 0)
      return [
        [d.r1 + d.r2, `Gerilim kaynağını koparmışsın. Kapanan gerilim kaynağı <b>düz teldir</b>, bu yüzden ${say(d.r3)} kΩ'un alt ucu C ile birleşir ve ${say(d.r2)} kΩ'a paralel olur.`],
        [d.r1 + d.r2 + d.r3, `Üç direnci seri saymışsın. B'den C'ye <b>iki ayrı yol</b> var, ${say(d.r2)} ile ${say(d.r3)} kΩ paralel.`],
        [d.r1 + d.r3, `Bu alt hatta göre bakmak olur ve ${say(d.r2)} kΩ'u atlar. Uçlar A ile C.`],
        [(d.r2 * d.r3) / (d.r2 + d.r3), `A'dan B'ye giderken geçilen ${say(d.r1)} kΩ eksik. Paralel ikiliye onu da ekle.`],
        [1 / (1 / d.r1 + 1 / d.r2 + 1 / d.r3), `Üçünü paralel saymışsın. ${say(d.r1)} kΩ, A ile B arasında tek yoldur: seri.`],
      ];
    if (adim === 1)
      return [
        [c.voc + d.v, `Bu V<sub>A</sub>, yani A'nın alt hatta göre gerilimi. C ucu toprakta değil, ${say(d.v)} V'ta. Farkı al: V<sub>A</sub> − V<sub>C</sub>.`],
        [d.r1 * d.i, `Yalnız ${say(d.r1)} kΩ'un gerilimini yazmışsın. A'dan C'ye giderken ${say(d.r2)} kΩ'dan da geçiliyor.`],
        [d.r1 * d.i + d.r2 * ii, 'Gerilim kaynağının kutbunu ters almışsın. Şekle bak: + uç hangi tarafta?'],
        [(d.r1 + d.r2) * d.i, `${say(d.r2)} kΩ'dan da ${say(d.i)} mA geçtiğini varsaymışsın. Akımın bir bölümü B'den aşağı iniyor.`],
        [d.r1 * d.i - d.r2 * c.i2, 'İki gerilimi çıkarmışsın. A\'dan C\'ye yürürken ikisi de düşüş, toplanırlar.'],
        [c.voc / 2, 'Bu, yük takılıyken yükte kalan gerilim. V<sub>oc</sub> yük sökükken ölçülür.'],
      ];
    return [
      [(c.voc * c.voc) / c.rth, 'Paydadaki 4 eksik. R<sub>th</sub> + R<sub>L</sub> = 2R<sub>th</sub>, karesi 4R<sub>th</sub>² eder.'],
      [(c.voc * c.voc) / (2 * c.rth), 'Bu, kaynağın verdiği toplam güç. Yarısı R<sub>th</sub>\'de kalır.'],
      [c.voc / (2 * c.rth), 'Bu akım (mA). Güç için karesini al, R<sub>L</sub> ile çarp.'],
      [c.voc / (4 * c.rth), 'Gerilimin karesini almamışsın.'],
      [c.p / 1000, 'Birimi W olarak düşünmüşsün. V² ÷ kΩ mW verir, burada mW soruluyor.'],
    ];
  }
  // hal: 'soru' | 'rth' | 'voc'
  function kopruCiz(d, hal) {
    const [A, B, C, y, alt] = [80, 200, 320, 92, 218];
    const rth = hal === 'rth';
    let o = '';
    if (hal === 'soru') o += D.tel([[A, y], [A, 34], [C, 34], [C, y]]) + D.direnc(B, 34, { cls: 'k11-yuk' }) + D.yazi(B, 12, 'R_L', 'k11-yad');
    else {
      o += D.tel([[A, y], [A, 46]]) + D.tel([[C, y], [C, 46]]);
      o += `<circle class="k11-uc" cx="${A}" cy="42" r="4.5"/><circle class="k11-uc" cx="${C}" cy="42" r="4.5"/>`;
      o += rth ? D.yazi(B, 30, 'R_th: A ile C arasından bak', 'k11-tad') : D.yazi(A + 24, 42, '+', 'dv-pol') + D.yazi(B, 42, 'V_oc = ?', 'k11-tad') + D.yazi(C - 24, 42, '−', 'dv-pol');
    }
    o += D.tel([[A, y], [C, y]]) + D.tel([[B, y], [B, alt]]) + D.tel([[A, alt], [C, alt]]);
    if (rth) {
      o += D.tel([[A, y], [A, 128]], 'k11-sonuk') + D.tel([[A, 182], [A, alt]], 'k11-sonuk') + D.yazi(A, 155, 'kopuk', 'dv-k');
      o += D.tel([[C, y], [C, alt]], 'k11-tel') + D.yazi(C + 12, 155, 'tel', 'k11-telad', 'start');
    } else {
      o += D.tel([[A, y], [A, alt]]) + D.tel([[C, y], [C, alt]]);
      o += D.kaynak(A, 155, 'I', 'yukari', { cls: 'dolu' }) + D.yazi(A - 26, 155, say(d.i) + ' mA', '', 'end');
      o += D.kaynak(C, 155, 'V', d.v > 0 ? 'yukari' : 'asagi', { cls: 'dolu' }) + D.yazi(C + 26, 155, say(Math.abs(d.v)) + ' V', '', 'start');
    }
    o += D.direnc(140, y) + D.direnc(260, y) + D.direnc(B, 155, { dik: true });
    o += D.yazi(140, y - 20, say(d.r1) + ' kΩ') + D.yazi(260, y - 20, say(d.r2) + ' kΩ') + D.yazi(B + (hal === 'voc' ? -14 : 16), hal === 'voc' ? 198 : 155, say(d.r3) + ' kΩ', '', hal === 'voc' ? 'end' : 'start');
    if (hal === 'voc')
      [[140, 'I_1'], [262, 'I_2']].forEach(([x, t]) => (o += `<path class="k11-goz" d="M${x - 17},168 A20,20 0 1 1 ${x + 10},173"/>` + `<path class="dv-ok" d="M-6,-5 L6,0 L-6,5 Z" transform="translate(${x + 8},${174}) rotate(150)"/>` + D.yazi(x, 156, t, 'dv-akim')));
    o += D.dugum(A, y) + D.dugum(B, y) + D.dugum(C, y) + D.dugum(B, alt);
    o += D.yazi(A - 14, y - 8, 'A', 'dv-vur') + D.yazi(B, y - 16, 'B', 'dv-vur') + D.yazi(C + 14, y - 8, 'C', 'dv-vur');
    return D.svg(400, 236, o, `Köprü yük devresi: ${say(d.i)} mA, ${say(d.r1)}, ${say(d.r2)}, ${say(d.r3)} kΩ, ${say(Math.abs(d.v))} V (${d.v > 0 ? 'artı' : 'eksi'} uç üstte)`);
  }
  // Her adımın çözüm yazısı
  function yol(d, adim) {
    const c = kopru(d);
    const isr = d.v > 0 ? '+ ' : '− ';
    const parca = (x) => (x < 0 || kes(x).includes('/') ? `(${kes(x)})` : say(x));
    if (adim === 0) return `R<sub>th</sub> = ${say(d.r1)} + (${say(d.r2)} · ${say(d.r3)}) ÷ (${say(d.r2)} + ${say(d.r3)}) = ${say(d.r1)} + ${say(c.rth - d.r1)} = <b>${say(c.rth)} kΩ</b>. Demek ki R<sub>L</sub> = ${say(c.rth)} kΩ.`;
    if (adim === 1)
      return (
        `I<sub>1</sub> = ${say(d.i)} mA. Sağ göz: ${say(d.r3)}(I<sub>2</sub> − ${say(d.i)}) + ${say(d.r2)}I<sub>2</sub> ${isr}${say(Math.abs(d.v))} = 0, buradan I<sub>2</sub> = ${kes(c.i2)} mA.<br>` +
        `V<sub>oc</sub> = ${say(d.r1)} · ${say(d.i)} + ${say(d.r2)} · ${parca(c.i2)} = <b>${say(c.voc)} V</b>`
      );
    return `P<sub>max</sub> = ${say(c.voc)}² ÷ (4 · ${say(c.rth)}) = ${say(c.voc * c.voc)} ÷ ${say(4 * c.rth)} = <b>${say(c.p)} mW</b>. Sağlama: yükte ${say(c.voc / 2)} V ve ${say(c.voc / 2 / c.rth)} mA var.`;
  }
  // Doğru: göreli %1'e kadar (yuvarlanmış cevaplar için)
  function degerlendir(d, adim, x) {
    const c = kopru(d);
    if (yakin(x, [c.rth, c.voc, c.p][adim], 0.01)) return { dogru: true };
    const t = tuzak(d, adim).find(([y]) => yakin(x, y, 0.01) && Math.abs(x - y) <= 0.01 * Math.max(Math.abs(y), 1e-3) + 1e-9);
    return { dogru: false, neden: t ? t[1] : null };
  }
  V.reg.gucAdim = function (host) {
    const c = D.kart(host, 'Köprü yük sorusunu adım adım çöz', 'k11');
    let d = SORU.s;
    let adim = 0;
    D.secim(c, 'Soru', [...Object.entries(SORU).map(([k, x]) => [k, x.ad]), ['r', 'Rastgele sayılar']], 's', (k) => basla(k === 'r' ? rastgele() : SORU[k]));
    const g = el('div', 'k11-ikili');
    const sol = el('div', 'viz-stage k1-sahne');
    const form = el('div', 'k11-form');
    g.append(sol, form);
    const ac = D.canli();
    ac.classList.add('k11-ac');
    const r = el('div', 'viz-row k1-sat');
    c.append(g, ac, r);
    const SAT = [['R_th', 'kΩ', 'Thevenin direnci'], ['V_oc', 'V', 'Açık devre gerilimi'], ['P_max', 'mW', 'Maksimum güç']].map(([h, b, ad]) => {
      const l = el('label', 'k11-gir', `<span>${D.html(h)}</span>`);
      const i = el('input', 'viz-in');
      Object.assign(i, { type: 'text', inputMode: 'decimal', autocomplete: 'off' });
      i.setAttribute('aria-label', `${ad}, ${b}`);
      i.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          bak();
        }
      });
      l.append(i, el('span', '', b));
      form.append(l);
      return { l, i };
    });
    const bB = D.dugme(r, 'Kontrol et', bak, 'primary');
    const bI = D.dugme(r, 'İpucu', () => yaz(IPUCU[adim]));
    const bG = D.dugme(r, 'Bu adımı göster', () => gec('', true));
    let asil = false;
    const bS = D.dugme(r, 'Soru şeklini göster', () => {
      asil = !asil;
      guncel();
    });
    const IPUCU = [
      'A\'dan gir, C\'ye ulaş. Gerilim kaynağı tel olduğu için alt hat ile C aynı noktadır. B\'de yol kaça ayrılıyor?',
      'Sol gözün akımını akım kaynağı belirler. Sağ göz için bir KVL denklemi yaz. Sonra A\'dan C\'ye yürüyüp gerilimleri topla.',
      'R<sub>L</sub> = R<sub>th</sub> takıldı. Formül: V<sub>oc</sub>² ÷ (4 · R<sub>th</sub>).',
    ];
    const yaz = (h, cls) => (ac.innerHTML = `<p class="${cls || ''}">${h}</p>`);
    function basla(x) {
      d = x;
      adim = 0;
      asil = false;
      SAT.forEach((s) => (s.i.value = ''));
      guncel();
      yaz('<b>1. adım.</b> Yük söküldü, kaynaklar kapatıldı. A ile C arasındaki direnç kaç kΩ?');
    }
    function guncel() {
      SAT.forEach((s, n) => {
        s.l.classList.toggle('simdi', n === adim);
        s.l.classList.toggle('tamam', n < adim);
        s.i.disabled = n !== adim;
      });
      bB.disabled = bI.disabled = bG.disabled = adim > 2;
      const k = kopru(d);
      bS.textContent = asil ? 'Adım şekline dön' : 'Soru şeklini göster';
      bS.setAttribute('aria-pressed', asil);
      if (asil) sol.innerHTML = kopruCiz(d, 'soru');
      else if (adim > 1) {
        const I = k.voc / 2 / k.rth;
        const son = adim > 2;
        sol.innerHTML = esdeger({ rl: k.rth, I, VL: son ? k.voc / 2 : null, hiz: 28 }, { v: say(k.voc) + ' V', rth: `R_th = ${say(k.rth)} kΩ`, rl: 'R_L', rl2: say(k.rth) + ' kΩ' });
      } else sol.innerHTML = kopruCiz(d, ['rth', 'voc'][adim]);
    }
    function gec(on, goster) {
      if (adim > 2) return;
      const k = kopru(d);
      const icerde = g.contains(document.activeElement) || r.contains(document.activeElement);
      SAT[adim].i.value = say([k.rth, k.voc, k.p][adim]);
      const h = yol(d, adim);
      adim++;
      asil = false;
      guncel();
      const sonra = ['', '<b>2. adım.</b> Kaynaklar geri geldi, yük hâlâ sökük. V<sub>oc</sub> kaç volt?', `<b>3. adım.</b> R<sub>L</sub> = ${say(k.rth)} kΩ takıldı. Yük kaç mW çeker?`, 'Bitti. Yukarıdan başka bir devre seç. Kutbu ters çevrilmiş hâlde R<sub>L</sub>\'nin değişmediğine, gücün değiştiğine dikkat et.'][adim];
      ac.innerHTML = `<p>${goster ? '' : '<b class="k1-ak">Doğru.</b> '}${h}</p><p>${sonra}</p>`;
      if (icerde && adim < 3) SAT[adim].i.focus({ preventScroll: true });
    }
    function bak() {
      if (adim > 2) return;
      const s = SAT[adim].i.value.trim().replace(/\s/g, '').replace('−', '-').replace(',', '.');
      let x = /^-?\d+(\.\d+)?\/\d+(\.\d+)?$/.test(s) ? s.split('/').reduce((a, b) => a / b) : /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? +s : NaN;
      if (!isFinite(x)) return yaz('Bir sayı yaz. Ondalık için virgül, kesir için 25/6 biçimi olur.', 'k1-not');
      const o = degerlendir(d, adim, x);
      if (o.dogru) return gec();
      yaz(`<b class="k1-pa">Olmadı.</b> ${o.neden || 'Bu sayı bilinen hatalardan birine uymuyor. İpucuna bak ya da işlemi yeniden yap.'}`);
    }
    basla(d);
  };

  // ================================================================ 4) güç ve verim: hangi direnç ayarlı?
  V.reg.gucVerim = function (host) {
    const c = D.kart(host, 'Güç ve verim: hangi direnci ayarlıyorsun?', 'k11');
    const VT = 12;
    let kip = 'L';
    let rth = 3;
    let rl = 3;
    D.secim(c, 'Ayarlanan direnç', [['L', 'Yükü (RL) ayarlıyorum'], ['T', 'İç direnci (Rth) ayarlıyorum']], 'L', (k) => {
      kip = k;
      ayar(3, 3);
    });
    const [sol, sag] = cift(c);
    const lg = el('div', 'viz-legend', '<span><i class="sw k11-sg"></i>Yükün gücü</span><span><i class="sw k11-sv"></i>Verim</span>');
    const kay = el('div', 'k1-kaylar');
    const cub = el('div', 'k11-pay');
    const ac = D.canli();
    ac.classList.add('k11-ac');
    const r = el('div', 'viz-row k1-sat');
    c.append(lg, kay, cub, ac, r);
    const kl = D.kaydir(kay, 'Yük RL', { min: 0.5, max: 15, step: 0.5, val: 3, yaz: (v) => say(v) + ' kΩ' }, (v) => {
      rl = v;
      ciz();
    });
    const kt = D.kaydir(kay, 'İç direnç Rth', { min: 0, max: 15, step: 0.5, val: 3, yaz: (v) => say(v) + ' kΩ' }, (v) => {
      rth = v;
      ciz();
    });
    const ayar = (t, l) => {
      rth = t;
      rl = l;
      kt.set(t);
      kl.set(l);
      ciz();
    };
    D.dugme(r, 'Ayarlanan direnci en iyi değere getir', () => {
      if (kip === 'L') ayar(rth, Math.max(0.5, rth));
      else ayar(0, rl);
    }, 'primary-soft');
    D.dugme(r, 'İkisini eşitle', () => (kip === 'L' ? ayar(rth, Math.max(0.5, rth)) : ayar(rl, rl)));
    D.dugme(r, 'Verimi %80 yap', () => {
      if (kip === 'L') {
        if (4 * rth > 15 || !rth) return ac.append(el('p', 'k1-not', rth ? `R<sub>L</sub> = 4 · ${say(rth)} = ${say(4 * rth)} kΩ gerekir, kaydırıcının dışında kalıyor. Önce R<sub>th</sub>'yi küçült.` : 'İç direnç 0 iken kayıp yok, verim zaten %100.'));
        ayar(rth, 4 * rth);
      } else {
        const x = rl / 4;
        rth = x;
        kt.set(x);
        kt.el.querySelector('output').textContent = say(x, 3) + ' kΩ';
        ciz();
      }
    });
    function ciz() {
      const g = guc(VT, rth, rl);
      const L = kip === 'L';
      // 100 % neyi gösteriyor? L: bu Rth için Pmax. T: bu RL için Rth = 0'daki güç
      const P0 = L ? (rth ? (VT * VT) / 4 / rth : null) : (VT * VT) / rl;
      sol.innerHTML = esdeger({ rl, ...g }, { v: VT + ' V', rth: `R_th = ${say(rth, 3)} kΩ`, rl: 'R_L', rl2: say(rl) + ' kΩ' });
      const e = eksen({ x: { max: 15, isaret: [0, 3, 6, 9, 12, 15], ad: L ? 'R_L (kΩ)' : 'R_th (kΩ)' }, y: { max: 108, isaret: [0, 25, 50, 75, 100], ad: '%' } });
      let o = e.s;
      const x = L ? rl : rth;
      if (P0) {
        const f = (q) => (100 * (L ? guc(VT, rth, q) : guc(VT, q, rl)).P) / P0;
        const h = (q) => 100 * (L ? q / (q + rth) : rl / (q + rl));
        o += e.dik(x) + e.egri(h, 'k11-ver') + e.egri(f) + e.nokta(x, h(x), 'ver') + e.nokta(x, f(x), '');
      } else o += D.yazi(e.L + e.W / 2, e.T + e.H / 2, 'R_th = 0: güç eğrisinin tepesi yok', 'dv-k');
      sag.innerHTML = D.svg(390, 256, o, `Yüzde olarak güç ve verim. Güç ${say(g.P)} mW, verim yüzde ${say(100 * g.eta, 0)}`);
      const yz = 100 * g.eta;
      cub.innerHTML =
        `<div class="k11-pb"><i class="yk" style="width:${yz}%"></i><i class="ky" style="width:${100 - yz}%"></i></div>` +
        `<p class="k1-h">Kaynak ${say(g.Pk)} mW veriyor: <b class="k11-yk">${say(g.P)} mW yüke</b>, <b class="k11-ky">${say(g.Pk - g.P)} mW R<sub>th</sub>'ye</b>. Verim <b>%${say(yz, 0)}</b>.</p>`;
      let t;
      let b;
      if (L) {
        const p = P0 ? (100 * g.P) / P0 : 0;
        b = !rth ? 'İç direnç yok' : yakin(rl, rth) ? 'En çok güç, ama verim yalnız %50' : `Güç P<sub>max</sub>'ın %${say(p, 0)}'${ek(p)}`;
        t = !rth
          ? 'R<sub>th</sub> = 0 olunca yükün gerilimi hep 12 V. Yük küçüldükçe güç sınırsız büyür, tepe oluşmaz. Gerçek kaynaklarda R<sub>th</sub> hiçbir zaman tam 0 değildir.'
          : yakin(rl, rth)
            ? 'İki direnç eşit, aynı akım geçiyor, aynı gücü harcıyorlar. Kaynağın gücü yarı yarıya bölünüyor.'
            : rl > rth
              ? 'Yük iç dirençten büyük: gücün çoğu yüke gidiyor, verim yüksek. Ama akım azaldığı için yükün aldığı <b>toplam</b> güç tepenin altında.'
              : 'Yük iç dirençten küçük: akım büyük, ama gücün çoğu R<sub>th</sub>\'de ısı oluyor. Hem güç hem verim düşük.';
      } else {
        b = rth === 0 ? 'En iyi durum: iç direnç yok' : `En iyi durumun %${say((100 * g.P) / P0, 0)}'${ek((100 * g.P) / P0)}`;
        t =
          rth === 0
            ? `Yük sabit, ${say(rl)} kΩ. 12 V'un hepsi yükte: 144 ÷ ${say(rl)} = ${say(P0)} mW. İç direnci buradan artırırsan güç yalnız düşer.`
            : (yakin(rl, rth) ? '<b>Dirençler eşit, ama tepe burada değil.</b> ' : '') + `Yük sabit. R<sub>th</sub> formülde yalnız paydada: 12² · ${say(rl)} ÷ (${say(rth, 3)} + ${say(rl)})². Küçülttükçe güç de verim de artar. En iyisi en küçük değerdir.`;
      }
      ac.innerHTML = `<p class="k1-hukum ${(L ? yakin(rl, rth) : rth === 0) ? 'ak' : ''}">${b}</p><p>${t}</p><p class="k1-kck">Grafikte %100: ${L ? (rth ? `bu R<sub>th</sub> için P<sub>max</sub> = ${say(P0)} mW` : 'tanımsız') : `R<sub>th</sub> = 0 iken yükün gücü = ${say(P0)} mW`}.</p>`;
    }
    ciz();
  };

  V.konu11 = { guc, kopru, SORU, tuzak, degerlendir, rastgele, ek, yol };
})();

/* Konu 12 arayüzleri: kdDonustur, kdSec, kdIndirge, kdGuc */
(function () {
  'use strict';
  const V = window.BZV;
  const D = V.D;
  const el = V.el;
  const say = D.say;
  const EPS = 1e-9;
  const yuk = (x) => (x >= 0 ? 'yukari' : 'asagi');
  const YON = (x) => (x >= 0 ? 'yukarı' : 'aşağı');
  const UST = (x) => (x >= 0 ? 'üstte' : 'altta');

  // ================================================================ hesap (dogrula/konu12.py bunları da sınar)
  // Yük bağlı iki eşdeğer. rl: null açık devre, 0 kısa devre. ters: akım kaynağının oku bilerek ters çizilmiş.
  function esdeger(vs, r, rl, ters) {
    const is = ((ters ? -1 : 1) * vs) / r;
    const acik = rl == null;
    const s = { i: acik ? 0 : vs / (r + rl), v: acik ? vs : (vs * rl) / (r + rl) };
    const v2 = acik ? is * r : (is * r * rl) / (r + rl);
    const p = { is, v: v2, i: acik ? 0 : (is * r) / (r + rl), ir: v2 / r };
    s.pk = vs * s.i;
    s.pr = s.i * s.i * r;
    s.py = s.v * s.i;
    p.pk = p.v * is;
    p.pr = p.v * p.ir;
    p.py = p.v * p.i;
    return { s, p };
  }

  // Devre durumu: n = üst teldeki düğümler (her biri alt tele inen elemanlar), b = düğümler arasındaki seri dirençler.
  // Eleman: R {v} · I {v>0 yukarı} · V {v>0 artı üstte} · VR {v, r} seri kol · IR {v, r} akım kaynağına seri direnç. y: dokunulmaz eleman.
  let sayac = 0;
  const E = (t, v, r, y) => ({ t, v, r, y: !!y, id: 'e' + ++sayac });
  const R = (v, y) => E('R', v, null, y);
  const SORU = {
    's1': { ad: 'Soru 12.1', bi: ['V', 'Ω', 'A'], ist: 'V', kur: () => ({ n: [[R(4), E('I', -3)], [R(8, 1)], [E('V', 12)]], b: [[R(2)], [R(3)]] }) },
    's2': { ad: 'Soru 12.2', bi: ['V', 'kΩ', 'mA'], ist: 'V', kur: () => ({ n: [[E('V', 12)], [R(6)], [E('I', 2)], [R(8, 1)]], b: [[R(3)], [R(2)], [R(4)]] }) },
    'i2': { ad: 'İkiz 12.2', bi: ['V', 'kΩ', 'mA'], ist: 'V', kur: () => ({ n: [[E('V', 24)], [R(3)], [E('I', 4)], [R(4, 1)]], b: [[R(6)], [R(2)], [R(4)]] }) },
    's3': { ad: 'Soru 12.3', bi: ['V', 'kΩ', 'mA'], ist: 'I', kur: () => ({ n: [[E('I', 8), R(3)], [E('VR', 12, 6)], [R(1), E('I', 4)]], b: [[R(6)], [R(2, 1)]] }) },
    'i3': { ad: 'İkiz 12.3', bi: ['V', 'kΩ', 'mA'], ist: 'I', kur: () => ({ n: [[E('I', 6), R(2)], [E('VR', 12, 3)], [R(2), E('I', 3)]], b: [[R(4)], [R(2, 1)]] }) },
    'e4': { ad: 'Ek 4', bi: ['V', 'Ω', 'A'], ist: 'V', kur: () => ({ n: [[E('V', 24), R(6)], [E('IR', 3, 5), R(4, 1)]], b: [[R(4)]] }) },
    'e5': { ad: 'Ek 5', bi: ['V', 'kΩ', 'mA'], ist: 'V', kur: () => ({ n: [[E('I', -4), R(3)], [R(6, 1)], [E('V', 18)]], b: [[R(3)], [R(6)]] }) },
  };
  // Durumu düğüm denklemleriyle çözer; istenen değeri döndürür (gerilim: + üstte, akım: sola doğru)
  function deger(s, ist) {
    const dal = [];
    let isAd = null;
    s.n.forEach((es, i) =>
      es.forEach((e) => {
        const u = 'n' + i;
        if (e.t === 'R') dal.push({ id: e.id, tip: 'R', u: [u, '0'], R: e.v });
        if (e.t === 'V') dal.push({ id: e.id, tip: 'V', u: [u, '0'], d: e.v });
        if (e.t === 'I') dal.push({ id: e.id, tip: 'I', u: ['0', u], d: e.v });
        if (e.t === 'VR') dal.push({ id: e.id + 'r', tip: 'R', u: [u, e.id], R: e.r }, { id: e.id, tip: 'V', u: [e.id, '0'], d: e.v });
        if (e.t === 'IR') dal.push({ id: e.id + 'r', tip: 'R', u: [e.id, u], R: e.r }, { id: e.id, tip: 'I', u: ['0', e.id], d: e.v });
        if (e.y) isAd = [e.id, e.v];
      })
    );
    s.b.forEach((rs, i) =>
      rs.forEach((e, k) => {
        const uc = (j) => (j === 0 ? 'n' + i : j === rs.length ? 'n' + (i + 1) : `b${i}_${j}`);
        dal.push({ id: e.id, tip: 'R', u: [uc(k + 1), uc(k)], R: e.v });
        if (e.y) isAd = [e.id, e.v];
      })
    );
    const c = D.dugumCoz(dal);
    return c && isAd ? (ist === 'V' ? c.I[isAd[0]] * isAd[1] : c.I[isAd[0]]) : NaN;
  }
  const par = (l) => 1 / l.reduce((a, x) => a + 1 / x, 0);
  // Bitiş biçimi: 'ab' akım bölücü, 'gb' gerilim bölücü, 'tg' tek göz
  function bitis(s) {
    const t = (es) => es.map((e) => e.t + (e.y ? '*' : '')).sort().join();
    if (s.n.length === 1) return t(s.n[0]) === 'I,R,R*' ? 'ab' : t(s.n[0]) === 'R*,VR' ? 'gb' : null;
    if (s.n.length !== 2) return null;
    const [x, y] = s.n.map(t);
    if ((x === 'I,R' && y === 'R*') || (y === 'I,R' && x === 'R*')) return 'ab';
    if ((x === 'V' && y === 'R*') || (y === 'V' && x === 'R*')) return 'gb';
    return x === 'V' && y === 'V' ? 'tg' : null;
  }
  // O anda yapılabilecek hamleler. s2: yeni durum, yasak: neden yapılamayacağı, vur: ilgili elemanlar, on: önerme sırası (küçük önce)
  function hamleler(s, bi, ist) {
    const [bv, br, ba] = bi;
    const h = [];
    const son = s.n.length - 1;
    const kop = () => ({ n: s.n.map((x) => [...x]), b: s.b.map((x) => [...x]) });
    const ekle = (o) => h.push(o);
    const IST = ist === 'V' ? 'V_o' : 'I_o';
    s.n.forEach((es, i) => {
      const Is = es.filter((e) => e.t === 'I');
      const Rs = es.filter((e) => e.t === 'R' && !e.y);
      const yk = es.find((e) => e.y);
      const v = es.find((e) => e.t === 'V');
      const uc = i === 0 || i === son;
      if (v && Rs.length) {
        const s2 = kop();
        s2.n[i] = es.filter((e) => !Rs.includes(e));
        ekle({ tur: 'sil', on: 1, ad: `Paralel ${say(Rs[0].v)} ${br}'u sil`, vur: Rs.map((e) => e.id), s2, yeni: [v.id],
          ne: `${say(Rs[0].v)} ${br}, ${say(Math.abs(v.v))} ${bv} kaynağa paralel. Uçlardaki gerilimi kaynak tutuyor, dışarısı bu direnci görmez.` });
      }
      es.filter((e) => e.t === 'IR').forEach((e) => {
        const s2 = kop();
        const y = E('I', e.v);
        s2.n[i] = es.map((x) => (x === e ? y : x));
        ekle({ tur: 'tel', on: 1, ad: `Kaynağa seri ${say(e.r)} ${br} yerine tel koy`, vur: [e.id], s2, yeni: [y.id],
          ne: `${say(e.r)} ${br}, akım kaynağına seri. Koldan her durumda ${say(Math.abs(e.v))} ${ba} geçer, direnç bunu değiştiremez.` });
      });
      if (Is.length > 1) {
        const s2 = kop();
        const t = Is.reduce((a, e) => a + e.v, 0);
        const y = E('I', t);
        s2.n[i] = es.filter((e) => e === Is[0] || !Is.includes(e)).map((e) => (e === Is[0] ? y : e));
        ekle({ tur: 'itop', on: 2, ad: 'Paralel akım kaynaklarını topla', vur: Is.map((e) => e.id), s2, yeni: [y.id],
          ne: `${Is.map((e) => `${say(Math.abs(e.v))} ${ba} ${YON(e.v)}`).join(' ile ')}: net <b>${say(Math.abs(t))} ${ba} ${YON(t)}</b>. ${Is.every((e) => e.v * Is[0].v > 0) ? 'Aynı yöndeler, toplanır.' : 'Ters yöndeler, büyükten küçük çıkar.'}` });
      }
      if (Rs.length > 1) {
        const s2 = kop();
        const t = par(Rs.map((e) => e.v));
        const y = R(t);
        s2.n[i] = es.filter((e) => e === Rs[0] || !Rs.includes(e)).map((e) => (e === Rs[0] ? y : e));
        const p = Rs.map((e) => say(e.v));
        ekle({ tur: 'rpar', on: 2, ad: `Paralel ${p.join(' ile ')} ${br}'u birleştir`, vur: Rs.map((e) => e.id), s2, yeni: [y.id],
          ne: `${p.join(' ∥ ')} = ${p.length === 2 ? `(${p[0]} · ${p[1]}) / (${p[0]} + ${p[1]}) = ` : ''}<b>${say(t)} ${br}</b>.${yk ? ` ${say(yk.v)} ${br}'u katmadık, çünkü istenen onun üstünde.` : ''}` });
      }
      if (yk && Rs.length)
        ekle({ tur: 'yasak', on: 99, ad: `${say(Rs[0].v)} ile ${say(yk.v)} ${br}'u birleştir`, vur: [Rs[0].id, yk.id],
          yasak: `${say(yk.v)} ${br} istenen eleman. Paralele katarsan şekilden silinir ve ${IST}'ı okuyacağın yer kalmaz. Onu sona kadar şekilde tut.` });
      if (Is.length === 1 && !Rs.length && yk && yk.t === 'R')
        ekle({ tur: 'yasak', on: 99, ad: `${say(Math.abs(Is[0].v))} ${ba} ile ${say(yk.v)} ${br}'u çevir`, vur: [Is[0].id, yk.id],
          yasak: `${say(yk.v)} ${br} istenen eleman. Dönüşen direncin gerilimi de akımı da değişir, bulduğun değer istenen değer olmaz.` });
      es.filter((e) => e.t === 'VR').forEach((e) => {
        if (s.n.length === 1) return;
        const s2 = kop();
        const a = E('I', e.v / e.r);
        const c = R(e.r);
        s2.n[i] = es.flatMap((x) => (x === e ? [c, a] : [x]));
        ekle({ tur: 'v2i', on: 4, ad: `${say(Math.abs(e.v))} ${bv} – ${say(e.r)} ${br} kolunu akım kaynağına çevir`, vur: [e.id], s2, yeni: [a.id, c.id],
          ne: `${say(Math.abs(e.v))} ${bv} ÷ ${say(e.r)} ${br} = <b>${say(Math.abs(a.v))} ${ba}</b>. + uç ${UST(e.v)}, ok <b>${YON(e.v)}</b>. ${say(e.r)} ${br} seriden <b>paralele</b> geçti.` });
      });
      if (Is.length === 1 && Rs.length === 1 && !v) {
        const kalan = es.filter((e) => e !== Is[0] && e !== Rs[0]);
        const gv = Is[0].v * Rs[0].v;
        const s2 = kop();
        const nv = E('V', gv);
        const nr = R(Rs[0].v);
        let yeni = [nv.id, nr.id];
        if (uc && !kalan.length && s.n.length > 1) {
          s2.n[i] = [nv];
          if (i === 0) s2.b[0] = [nr, ...s.b[0]];
          else s2.b[i - 1] = [...s.b[i - 1], nr];
        } else if (s.n.length === 1) {
          s2.n = [[nv], kalan];
          s2.b = [[nr]];
        } else {
          const k = E('VR', gv, Rs[0].v);
          s2.n[i] = [k, ...kalan];
          yeni = [k.id];
        }
        ekle({ tur: 'i2v', on: uc && !kalan.length ? 5 : 8, ad: `${say(Math.abs(Is[0].v))} ${ba} ∥ ${say(Rs[0].v)} ${br} çiftini gerilim kaynağına çevir`, vur: [Is[0].id, Rs[0].id], s2, yeni,
          ne: `${say(Math.abs(Is[0].v))} ${ba} · ${say(Rs[0].v)} ${br} = <b>${say(Math.abs(gv))} ${bv}</b>. Ok ${YON(gv)}, öyleyse + uç <b>${UST(gv)}</b>. ${say(Rs[0].v)} ${br} paralelden <b>seriye</b> geçti.` });
      }
      if (v && es.length === 1 && uc && s.n.length > 1) {
        const bi2 = i === 0 ? 0 : i - 1;
        const kom = i === 0 ? 1 : i - 1;
        const rs = s.b[bi2];
        if (rs.length === 1 && !s.n[kom].some((e) => e.t === 'V')) {
          const r = rs[0];
          const on = `${say(Math.abs(v.v))} ${bv} ile seri ${say(r.v)} ${br}'u akım kaynağına çevir`;
          if (r.y) ekle({ tur: 'yasak', on: 99, ad: on, vur: [v.id, r.id], yasak: `İstenen ${IST} bu dirençten geçiyor. Dönüşümden sonra dirençten başka bir akım geçer, ${IST} kaybolur.` });
          else {
            const s2 = kop();
            const a = E('I', v.v / r.v);
            const c = R(r.v);
            s2.n[kom] = i === 0 ? [a, c, ...s.n[kom]] : [...s.n[kom], c, a];
            s2.n.splice(i, 1);
            s2.b.splice(bi2, 1);
            ekle({ tur: 'v2i', on: 3, ad: on, vur: [v.id, r.id], s2, yeni: [a.id, c.id],
              ne: `${say(Math.abs(v.v))} ${bv} ÷ ${say(r.v)} ${br} = <b>${say(Math.abs(a.v))} ${ba}</b>. + uç ${UST(v.v)}, ok <b>${YON(v.v)}</b>. ${say(r.v)} ${br} seriden <b>paralele</b> geçti.` });
          }
        }
      }
      if (uc && yk && es.length === 1 && s.n.length > 1) {
        const r = s.b[i === 0 ? 0 : i - 1];
        if (r.length) ekle({ tur: 'yasak', on: 99, ad: `Seri ${say(r[r.length - 1].v)} ile ${say(yk.v)} ${br}'u topla`, vur: [r[r.length - 1].id, yk.id],
          yasak: `Bu ikisi gerçekten seri, akımları aynı. Ama istenen bir <b>gerilim</b>: toplam direncin gerilimi, tek başına ${say(yk.v)} ${br}'un gerilimi değildir. Toplarsan ${IST}'ı gerilim bölücüyle ayrıca ayırman gerekir.` });
      }
    });
    s.b.forEach((rs, i) => {
      if (rs.length < 2) return;
      const y = rs.some((e) => e.y);
      const s2 = kop();
      const t = R(rs.reduce((a, e) => a + e.v, 0), y);
      s2.b[i] = [t];
      ekle({ tur: 'rser', on: y ? 7 : 2, ad: `Seri ${rs.map((e) => say(e.v)).join(' ile ')} ${br}'u topla`, vur: rs.map((e) => e.id), s2, yeni: [t.id],
        ne: `${rs.map((e) => say(e.v)).join(' + ')} = <b>${say(t.v)} ${br}</b>.${y ? ' İstenen bir akım ve seri dirençlerin hepsinden aynı akım geçiyor, bu yüzden toplamak serbest.' : ''}` });
    });
    return h.sort((a, b) => (a.on > 90) - (b.on > 90));
  }
  const oneri = (s, bi, ist) => hamleler(s, bi, ist).filter((x) => !x.yasak).sort((a, b) => a.on - b.on)[0];
  function sonHesap(s, bi, ist) {
    const [bv, br, ba] = bi;
    const b = bitis(s);
    const hep = s.n.flat();
    const ser = s.b.flat();
    const d = deger(s, ist);
    if (b === 'tg') {
      const [sol, sag] = [s.n[0][0].v, s.n[1][0].v];
      return `<b>Tek göz kaldı.</b> ${D.html('I_o')} sola doğru: sağdaki kaynak iter, soldaki karşı koyar. ${D.html('I_o')} = (${say(sag)} − ${say(sol)}) / (${ser.map((e) => say(e.v)).join(' + ')}) = <b>${say(d)} ${ba}</b>.${d < 0 ? ' Eksi: gerçek akım sağa doğru.' : ''}`;
    }
    const yk = hep.find((e) => e.y);
    if (b === 'gb') {
      const g = hep.find((e) => e.t[0] === 'V');
      const rs = [...ser.map((e) => e.v), ...(g.r ? [g.r] : []), yk.v];
      return `<b>Gerilim bölücü kaldı.</b> ${D.html('V_o')} = ${say(g.v)} · ${say(yk.v)} / (${rs.map((x) => say(x)).join(' + ')}) = <b>${say(d)} ${bv}</b>.`;
    }
    const i = hep.find((e) => e.t === 'I');
    const r = hep.find((e) => e.t === 'R' && !e.y);
    const kol = [...ser.map((e) => e.v), yk.v];
    return `<b>Akım bölücü kaldı.</b> ${D.html('I_o')} = ${say(i.v)} · ${say(r.v)} / (${[r.v, ...kol].map((x) => say(x)).join(' + ')}) = ${say(d / yk.v)} ${ba}. ${D.html('V_o')} = ${say(d / yk.v)} · ${say(yk.v)} = <b>${say(d)} ${bv}</b>.`;
  }

  // ================================================================ çizim
  const halka = (x, y, w, h, sag, sol) => `<rect class="k12-halka" x="${x - (sol || w / 2)}" y="${y - h / 2}" width="${(sol || w / 2) + (sag || w / 2)}" height="${h}" rx="12"/>`;
  // Elemanın sağındaki yazının uzandığı yer (merkezden)
  const boy = (e, bi) => {
    const t = `${say(Math.abs(e.v))} ${{ R: bi[1], V: bi[0], VR: bi[0] }[e.t] || bi[2]}`.length;
    return Math.max((e.t === 'R' ? 17 : 25) + 9.6 * t, e.r ? 17 + 9 * `${say(e.r)} ${bi[1]}`.length : 0);
  };
  function ciz(s, bi, ist, vur) {
    const [bv, br, ba] = bi;
    const U = 44;
    const A = 224;
    const O = (U + A) / 2;
    const K = 84;
    let x = 34;
    let o = '';
    let ust = '';
    let alt = '';
    const sut = [];
    const v = (id) => vur && vur.includes(id);
    s.n.forEach((es, i) => {
      const xs = es.map((e, k) => {
        if (k) x += Math.max(K, boy(es[k - 1], bi) + (e.t === 'R' ? 26 : 34));
        if (e.y && (k || i)) x += 22;
        return x;
      });
      sut.push(xs);
      es.forEach((e, k) => {
        const cx = xs[k];
        const c = v(e.id) ? 'k12-v' : '';
        o += D.tel([[cx, U], [cx, A]]);
        if (v(e.id)) alt += halka(cx, O, 56, e.t.length > 1 ? 150 : e.y && ist === 'V' ? 104 : 70, boy(e, bi) + 5, e.y && ist === 'V' ? 42 : e.t === 'R' ? 19 : 25);
        const et = (y, t, cl) => D.yazi(cx + (e.t === 'R' ? 17 : 25), y, t, cl || '', 'start');
        if (e.t === 'R') o += D.direnc(cx, O, { dik: true, cls: (e.y ? 'k12-ist ' : '') + c }) + et(O, `${say(e.v)} ${br}`, e.y ? 'k12-iad' : '');
        if (e.t === 'V') o += D.kaynak(cx, O, 'V', yuk(e.v), { cls: c }) + et(O, `${say(Math.abs(e.v))} ${bv}`);
        if (e.t === 'I') o += D.kaynak(cx, O, 'I', yuk(e.v), { cls: c }) + et(O, `${say(Math.abs(e.v))} ${ba}`);
        if (e.t === 'VR' || e.t === 'IR') {
          o += D.direnc(cx, O - 42, { dik: true, cls: c }) + D.yazi(cx + 17, O - 42, `${say(e.r)} ${br}`, '', 'start');
          o += D.kaynak(cx, O + 32, e.t[0], yuk(e.v), { cls: c }) + et(O + 32, `${say(Math.abs(e.v))} ${e.t === 'VR' ? bv : ba}`);
        }
        if (e.y && ist === 'V') o += D.yazi(cx - 17, O - 36, '+', 'dv-pol k12-iad') + D.yazi(cx - 25, O, 'V_o', 'k12-iad') + D.yazi(cx - 17, O + 36, '−', 'dv-pol k12-iad');
      });
      if (s.b[i]) {
        const rs = s.b[i];
        const bas = x;
        rs.forEach((e, k) => {
          const cx = bas + K * (k + 0.5) + 6;
          if (v(e.id)) alt += halka(cx, U - 8, 62, 52);
          ust += D.direnc(cx, U, { cls: (e.y ? 'k12-ist ' : '') + (v(e.id) ? 'k12-v' : '') }) + D.yazi(cx, U - 22, `${say(e.v)} ${br}`, e.y ? 'k12-iad' : '');
          if (e.y) ust += D.tel([[cx + 16, U + 21], [cx - 20, U + 21]], 'k12-io') + D.ok(cx - 24, U + 21, 'sol') + D.yazi(cx + 29, U + 21, 'I_o', 'dv-akim');
        });
        x += K * rs.length + 12;
      }
    });
    const son = sut[sut.length - 1];
    const x1 = son[son.length - 1];
    let t = D.tel([[sut[0][0], U], [x1, U]]) + D.tel([[sut[0][0], A], [x1, A]]);
    const uz = sut.flat();
    uz.forEach((q) => (t += q > uz[0] && q < x1 ? D.dugum(q, U) + D.dugum(q, A) : ''));
    const sozel = s.n.map((es, i) => `${i + 1}. düğüm: ${es.map((e) => ({ R: 'direnç', V: 'gerilim kaynağı', I: 'akım kaynağı', VR: 'dirençli gerilim kaynağı kolu', IR: 'dirençli akım kaynağı kolu' }[e.t] + ' ' + say(Math.abs(e.v)) + (e.t === 'I' || e.t === 'IR' ? ' ' + YON(e.v) : ''))).join(', ')}`).join('; ');
    return D.svg(x1 + boy(s.n[s.n.length - 1].slice(-1)[0], bi) + 14, A + 16, t + alt + ust + o, 'Devrenin şu anki hâli. ' + sozel);
  }
  // İki eşdeğerden biri, uçlarında yük
  function kutu(tip, vs, r, rl, d, ters) {
    const U = 46;
    const A = 206;
    const O = 126;
    const acik = rl == null;
    const xy = tip === 'V' ? 236 : 262;
    let o = D.tel([[50, A], [50, U], [xy, U]]) + D.tel([[50, A], [xy, A]]);
    if (tip === 'V') {
      o += D.kaynak(50, O, 'V', yuk(vs), { cls: 'dolu' }) + D.yazi(76, O, say(Math.abs(vs)) + ' V', '', 'start');
      o += D.direnc(126, U) + D.yazi(126, U - 22, say(r) + ' kΩ');
    } else {
      const is = d.is;
      o += D.kaynak(50, O, 'I', yuk(is), { cls: 'dolu ' + (ters ? 'k12-yan' : '') }) + D.yazi(76, O, say(Math.abs(is)) + ' mA', ters ? 'k12-yad' : '', 'start');
      o += D.tel([[156, U], [156, A]]) + D.direnc(156, O, { dik: true }) + D.yazi(173, O, say(r) + ' kΩ', '', 'start') + D.dugum(156, U) + D.dugum(156, A);
    }
    if (acik) o += `<circle class="k12-uc" cx="${xy}" cy="${U}" r="4"/><circle class="k12-uc" cx="${xy}" cy="${A}" r="4"/>` + D.yazi(xy + 14, O, 'açık', 'dv-k', 'start');
    else if (rl === 0) o += D.tel([[xy, U], [xy, A]], 'k12-kisa') + D.yazi(xy + 14, O, 'tel', 'dv-k', 'start');
    else o += D.tel([[xy, U], [xy, A]]) + D.direnc(xy, O, { dik: true, cls: 'k12-ist' }) + D.yazi(xy + 17, O, say(rl) + ' kΩ', 'k12-iad', 'start');
    if (!acik && Math.abs(d.i) > EPS) {
      const q = xy - 38;
      o += D.ok(q, U, d.i > 0 ? 'sag' : 'sol') + D.yazi(q, U - 22, say(Math.abs(d.i)) + ' mA', 'dv-akim');
    }
    o += D.yazi(xy, U - 14, 'a', 'k12-uad') + D.yazi(xy, A + 15, 'b', 'k12-uad');
    return D.svg(330, 230, o, `${tip === 'V' ? 'Gerilim kaynaklı' : 'Akım kaynaklı'} eşdeğer, yük gerilimi ${say(d.v)} V, yük akımı ${say(d.i)} mA`);
  }
  function cift(c) {
    const g = el('div', 'k12-cift');
    const y = ['Gerilim kaynağı, seri direnç', 'Akım kaynağı, paralel direnç'].map((t) => {
      const k = el('div', '');
      k.append(el('div', 'k12-bas', t));
      const s = el('div', 'viz-stage k1-sahne');
      const a = el('div', 'k12-olc');
      k.append(s, a);
      g.append(k);
      return [s, a];
    });
    c.append(g);
    return y;
  }

  // ---------------------------------------------------------------- 1) dönüştürücü
  V.reg.kdDonustur = function (host) {
    const c = D.kart(host, 'Kaynak dönüştürücü', 'k12');
    const s = { v: 10, isr: 1, r: 1, rl: 4, tip: 'r', ters: false, son: '' };
    const sec = D.secim(c, 'Uçlara takılan', [['a', 'Açık uç'], ['r', 'Yük direnci'], ['k', 'Kısa devre']], 'r', (k) => ((s.tip = k), git('yuk')));
    const [sol, sag] = cift(c);
    const kay = el('div', 'k1-kaylar');
    const r = el('div', 'viz-row k1-sat');
    const ac = D.canli();
    ac.classList.add('k12-ac');
    c.append(kay, r, ac);
    const kv = D.kaydir(kay, 'Gerilim kaynağı', { min: 1, max: 24, val: 10, yaz: (x) => say(x) + ' V' }, (x) => ((s.v = x), git('v')));
    const kr = D.kaydir(kay, 'Direnç R', { min: 1, max: 10, val: 1, yaz: (x) => say(x) + ' kΩ' }, (x) => ((s.r = x), git('r')));
    const ky = D.kaydir(kay, 'Yük', { min: 1, max: 20, val: 4, yaz: (x) => say(x) + ' kΩ' }, (x) => {
      s.rl = x;
      s.tip = 'r';
      sec('r');
      git('yuk');
    });
    D.dugme(r, 'Kutupları ters çevir', () => ((s.isr = -s.isr), git('kutup')), 'primary-soft');
    const bT = D.dugme(r, 'Oku bilerek yanlış çiz', () => ((s.ters = !s.ters), git('ters')));
    D.dugme(r, 'Tahtadaki örnek', () => {
      Object.assign(s, { v: 10, isr: 1, r: 1, rl: 4, tip: 'r', ters: false });
      kv.set(10), kr.set(1), ky.set(4), sec('r');
      git('');
    });
    function git(son) {
      s.son = son;
      const rl = s.tip === 'a' ? null : s.tip === 'k' ? 0 : s.rl;
      const vs = s.isr * s.v;
      const e = esdeger(vs, s.r, rl, s.ters);
      bT.textContent = s.ters ? 'Oku düzelt' : 'Oku bilerek yanlış çiz';
      bT.setAttribute('aria-pressed', s.ters);
      sol[0].innerHTML = kutu('V', vs, s.r, rl, e.s);
      sag[0].innerHTML = kutu('I', vs, s.r, rl, e.p, s.ters);
      const olc = (d) => `<span>a–b gerilimi <b>${say(d.v)} V</b></span><span>a'dan çıkan akım <b>${say(d.i)} mA</b></span>`;
      sol[1].innerHTML = olc(e.s);
      sag[1].innerHTML = olc(e.p);
      const h = `<p class="k1-h">${D.html('I_s')} = ${say(s.v)} V ÷ ${say(s.r)} kΩ = <b>${say(s.v / s.r)} mA</b></p>`;
      if (s.ters) {
        ac.innerHTML = `<p class="k1-hukum pa">Eşdeğer değil</p>${h}<p>Değer doğru, yön yanlış. Gerilim kaynağının + ucu ${UST(vs)}, ok ise ${YON(-vs)} bakıyor. Yüke giden akım ve gerilim <b>ters işaretli</b> çıktı. Ok, kaynağın içinde −'den +'ya gitmeli.</p>`;
        return;
      }
      const ned = {
        kutup: `Kutupları çevirdin, + uç artık <b>${UST(vs)}</b>. Ok da döndü: <b>${YON(vs)}</b>. İkisi birlikte döndüğü için iki devre hâlâ eşdeğer.`,
        r: `R iki tarafta birden değişti. Gerilim kaynağı aynı kaldı, akım kaynağı yeniden hesaplandı. R büyüdükçe akım kaynağı küçülür.`,
        v: `Gerilimi değiştirince akım kaynağı aynı oranda değişti, çünkü R sabit.`,
        yuk: rl == null ? `Açık uçta soldaki dirençten akım geçmez, uçlarda ${say(vs)} V'un tamamı görünür. Sağda akımın tamamı R'den döner: ${say(e.p.is)} · ${say(s.r)} = ${say(e.p.v)} V.`
          : rl === 0 ? `Tel gerilimi 0 yapar. Solda akımı yalnız R sınırlar: ${say(vs)} ÷ ${say(s.r)} = ${say(e.s.i)} mA. Sağda R'nin gerilimi 0, ona akım kalmaz, ${say(e.p.is)} mA'in tamamı telden geçer.`
          : `Yük değişti, ama iki kaynağın değerine dokunmadık. Dönüşüm yüke bağlı değildir.`,
      }[son] || 'Soldaki direnç seri, sağdaki paralel. Yük ikisini ayırt edemiyor.';
      ac.innerHTML = `<p class="k1-hukum ak">Eşdeğer: iki tarafta aynı sonuç</p>${h}<p>${ned}</p>`;
    }
    git('');
  };

  // ---------------------------------------------------------------- 2) eşdeğeri seç
  // Parça: t = VR (seri) | IP (paralel) | VP (gerilim ∥ direnç) | IS (akım, seri direnç) | V | I. a: değer, işareti yön
  function parca(p, ad) {
    const U = 34;
    const A = 146;
    const O = 90;
    const ger = p.t[0] === 'V';
    let o = D.tel([[36, A], [36, U], [170, U]]) + D.tel([[36, A], [170, A]]);
    o += D.kaynak(36, O, ger ? 'V' : 'I', yuk(p.a), { cls: 'dolu' }) + D.yazi(61, O, say(Math.abs(p.a)) + (ger ? ' V' : ' A'), '', 'start');
    if (p.t[1] === 'R' || p.t[1] === 'S') o += D.direnc(106, U) + D.yazi(106, U - 21, say(p.r) + ' Ω');
    if (p.t[1] === 'P') o += D.tel([[122, U], [122, A]]) + D.direnc(122, O, { dik: true }) + D.yazi(139, O, say(p.r) + ' Ω', '', 'start') + D.dugum(122, U) + D.dugum(122, A);
    o += `<circle class="k12-uc" cx="174" cy="${U}" r="4"/><circle class="k12-uc" cx="174" cy="${A}" r="4"/>`;
    return D.svg(192, 164, o, ad || anlat(p));
  }
  const anlat = (p) => `${say(Math.abs(p.a))} ${p.t[0] === 'V' ? 'volt, artı ucu ' + UST(p.a) : 'amper, ok ' + YON(p.a)}${p.r ? `, ${say(p.r)} ohm ${p.t[1] === 'P' ? 'paralel' : 'seri'}` : ', dirençsiz'}`;
  // [parça, doğru, neden] seçenekleri; parça null: "çevrilemez"
  function soruKur(t, a, r) {
    const y = (tt, aa, rr) => ({ t: tt, a: aa, r: rr });
    const b = Math.abs(a);
    if (t === 'VR') {
      const d = a / r;
      return { p: y('VR', a, r), s: [
        [y('IP', d, r), 1, `Gerilim kaynağına tam seri direnç var. ${say(b)} ÷ ${say(r)} = ${say(b / r)} A. + uç ${UST(a)}, ok ${YON(a)}. Direnç paralele geçti.`],
        [y('IP', -d, r), 0, `Değer doğru, yön ters. + uç ${UST(a)}, öyleyse ok ${YON(a)} bakmalı.`],
        [y('IP', a * r, r), 0, `Çarpmışsın. Gerilimden akıma geçerken <b>bölünür</b>: ${say(b)} ÷ ${say(r)} = ${say(b / r)} A.`],
        [null, 0, `Dönüşür: kaynağın yanında tam seri bir direnç var.`]] };
    }
    if (t === 'IP') {
      const d = a * r;
      return { p: y('IP', a, r), s: [
        [y('VR', d, r), 1, `Akım kaynağına tam paralel direnç var. ${say(b)} · ${say(r)} = ${say(b * r)} V. Ok ${YON(a)}, + uç ${UST(a)}. Direnç seriye geçti.`],
        [y('VR', -d, r), 0, `Değer doğru, kutuplar ters. Ok ${YON(a)} bakıyor, öyleyse + uç ${UST(a)} olmalı.`],
        [y('VP', d, r), 0, `Direnç eski yerinde kalmış. Gerilim kaynağına paralel direnç dışarıya etkisizdir. Direnç <b>seriye</b> geçmeli.`],
        [null, 0, `Dönüşür: kaynağın yanında tam paralel bir direnç var.`]] };
    }
    if (t === 'VP')
      return { p: y('VP', a, r), s: [
        [y('V', a), 1, `Direnç gerilim kaynağına <b>paralel</b>. Uçlarda her durumda ${say(b)} V var, dışarısı ${say(r)} Ω'u görmez. Parça tek başına ${say(b)} V kaynakla aynıdır.`],
        [y('IP', a / r, r), 0, `${say(b)} ÷ ${say(r)} yapmak için direncin <b>seri</b> olması gerekirdi. Burada paralel. Senin seçtiğin parçanın ucuna yük takınca gerilim düşer, asıl parçada düşmez.`],
        [y('VR', a, r), 0, `Direnç seriye alınmış. Uçlara yük takınca bu dirençte gerilim düşer. Asıl parçada uçlar hep ${say(b)} V'ta kalır.`],
        [null, 0, `Akım kaynağına çevrilemez, bu doğru. Ama daha yalın bir eşdeğeri var: etkisiz direnç silinir.`]] };
    if (t === 'IS')
      return { p: y('IS', a, r), s: [
        [y('I', a), 1, `Direnç akım kaynağına <b>seri</b>. Koldan her durumda ${say(b)} A geçer, dışarısı ${say(r)} Ω'u görmez. Parça tek başına ${say(b)} A kaynakla aynıdır.`],
        [y('VR', a * r, r), 0, `${say(b)} · ${say(r)} yapmak için direncin <b>paralel</b> olması gerekirdi. Burada seri.`],
        [y('IP', a, r), 0, `Direnç paralele alınmış. O zaman akımın bir kısmı dirençten döner, dışarıya ${say(b)} A çıkmaz. Asıl parçada hepsi çıkar.`],
        [null, 0, `Gerilim kaynağına çevrilemez, bu doğru. Ama daha yalın bir eşdeğeri var: etkisiz direnç yerine tel konur.`]] };
    if (t === 'V')
      return { p: y('V', a), s: [
        [null, 1, `Seri direnç yok, yani R = 0. ${say(b)} ÷ 0 tanımsızdır. İdeal gerilim kaynağının akım kaynaklı eşdeğeri yoktur.`],
        [y('I', a), 0, `Volt sayısını amper diye yazamazsın. İdeal akım kaynağı akımı sabit tutar, ideal gerilim kaynağı gerilimi. Hiçbir zaman eşdeğer olmazlar.`],
        [y('IP', a, 1), 0, `Bu, ${say(b)} V ile <b>seri 1 Ω</b>'un eşdeğeridir. Asıl parçada seri direnç yok.`],
        [y('VR', a, 1), 0, `Olmayan bir direnç eklenmiş. Yük takılınca uçlardaki gerilim düşer, asıl parçada düşmez.`]] };
    return { p: y('I', a), s: [
      [null, 1, `Paralel direnç yok, yani direnç sonsuz. ${say(b)} · ∞ bir sayı değildir. İdeal akım kaynağının gerilim kaynaklı eşdeğeri yoktur.`],
      [y('V', a), 0, `Amper sayısını volt diye yazamazsın. İdeal akım kaynağı ile ideal gerilim kaynağı hiçbir zaman eşdeğer olmaz.`],
      [y('VR', a, 1), 0, `Bu, ${say(b)} A ile <b>paralel 1 Ω</b>'un eşdeğeridir. Asıl parçada paralel direnç yok.`],
      [y('IP', a, 1), 0, `Olmayan bir direnç eklenmiş. Akımın bir kısmı ondan döner, dışarıya ${say(b)} A çıkmaz.`]] };
  }
  const rnd = (a) => a[Math.floor(Math.random() * a.length)];
  function rastgele(t) {
    const r = rnd([2, 3, 4, 5, 6]);
    const k = rnd([2, 3, 4, 5]);
    const y = rnd([1, -1]);
    return soruKur(t, y * (t[0] === 'V' ? k * r : k), r);
  }
  V.reg.kdSec = function (host) {
    const c = D.kart(host, 'Eşdeğeri hangisi antrenmanı', 'k12');
    const ust = el('div', 'k1-bas', '<b>Uçlarından bakınca bu parçanın eşdeğeri hangisi?</b><span class="k1-puan"></span>');
    const puan = ust.querySelector('.k1-puan');
    const g = el('div', 'k1-iki k12-sor');
    const sol = el('div', 'viz-stage k1-sahne');
    const sag = D.canli();
    g.append(sol, sag);
    const op = el('div', 'k12-op');
    const r = el('div', 'viz-row k1-sat');
    c.append(ust, g, op, r);
    const bS = D.dugme(r, 'Sıradaki', () => yeni(), 'primary');
    r.append(el('span', 'viz-hint', '1–4 tuşları seçer, Enter sıradakine geçer.'));
    const sira = ['VR', 'IP', 'VP', 'VR', 'IS', 'IP', 'V', 'I'];
    let n = 0;
    let dogru = 0;
    let bitti;
    let q;
    let ds;
    function yeni() {
      q = rastgele(sira[n % sira.length]);
      const oy = q.s.filter((x) => x[0]).sort(() => Math.random() - 0.5);
      ds = [...oy, q.s.find((x) => !x[0])];
      bitti = false;
      const odak = r.contains(document.activeElement);
      bS.disabled = true;
      sol.innerHTML = parca(q.p);
      sag.innerHTML = '<p>Önce şunu sor: direnç kaynağa <b>seri</b> mi, <b>paralel</b> mi, yoksa hiç mi yok? Sonra yöne bak.</p>';
      op.innerHTML = '';
      ds.forEach((x, i) => {
        const b = el('button', 'k12-sec', `<span class="k12-no">${i + 1}</span>` + (x[0] ? parca(x[0]) : '<span class="k12-yok">Öbür kaynak türüyle yazılamaz, sadeleşmez</span>'));
        b.type = 'button';
        b.onclick = () => cevap(i);
        op.append(b);
      });
      puan.textContent = n ? `Doğru: ${dogru} / ${n}` : '';
      if (odak) op.firstChild.focus();
    }
    function cevap(i) {
      if (bitti) return;
      bitti = true;
      n++;
      const d = ds[i][1];
      if (d) dogru++;
      [...op.children].forEach((b, k) => {
        b.disabled = true;
        b.classList.toggle('dogru', !!ds[k][1]);
        b.classList.toggle('yanlis', k === i && !d);
      });
      sag.innerHTML = `<p class="k1-hukum ${d ? 'ak' : 'pa'}">${d ? 'Doğru' : 'Yanlış'}</p><p>${ds[i][2]}</p>` + (d ? '' : `<p class="k1-not"><b>Doğrusu ${ds.findIndex((x) => x[1]) + 1}:</b> ${ds.find((x) => x[1])[2]}</p>`);
      puan.textContent = `Doğru: ${dogru} / ${n}`;
      bS.disabled = false;
      bS.focus({ preventScroll: true });
    }
    c.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !/^[1-4]$/.test(e.key) || bitti) return;
      cevap(+e.key - 1);
      e.preventDefault();
    });
    yeni();
  };

  // ---------------------------------------------------------------- 3) devreyi küçült
  V.reg.kdIndirge = function (host) {
    const c = D.kart(host, 'Devreyi adım adım küçültme', 'k12');
    let k = 's1';
    let gec;
    let vur;
    let ne;
    D.secim(c, 'Soru', Object.entries(SORU).map(([a, q]) => [a, q.ad]), k, (a) => ((k = a), bas()));
    const sahne = el('div', 'viz-stage k1-sahne k12-dev');
    const ac = D.canli();
    ac.classList.add('k12-ac');
    const hb = el('div', 'k12-hb', '');
    const hm = el('div', 'k12-hm');
    const r = el('div', 'viz-row k1-sat');
    const def = el('ol', 'k12-def');
    c.append(sahne, ac, hb, hm, r, def);
    const bO = D.dugme(r, 'Sıradaki hamleyi göster', () => {
      const q = SORU[k];
      yap(oneri(son(), q.bi, q.ist));
    }, 'primary');
    const bG = D.dugme(r, 'Geri al', () => {
      gec.pop();
      vur = null;
      ne = '<p>Son hamleyi geri aldın. Başka bir yol da deneyebilirsin.</p>';
      goster();
    });
    const bB = D.dugme(r, 'Baştan', () => bas());
    const son = () => gec[gec.length - 1].s;
    function bas() {
      const q = SORU[k];
      gec = [{ s: q.kur() }];
      vur = null;
      ne = `<p><b>${q.ad}.</b> Renkli direnç istenen elemandır, ona dokunma. Kaynağın yanındaki dirence bak: seri mi, paralel mi? Bir hamle seç.</p>`;
      goster();
    }
    function yap(x) {
      if (!x) return;
      if (x.yasak) {
        vur = x.vur;
        ne = `<p class="k1-hukum pa">Bu hamle olmaz</p><p>${x.yasak.replace(/([VI])_o/g, '<i class="dv-i">$1</i><sub>o</sub>')}</p>`;
        goster(true);
        return;
      }
      const q = SORU[k];
      const ayni = Math.abs(deger(x.s2, q.ist) - deger(gec[0].s, q.ist)) < 1e-6;
      gec.push({ s: x.s2, ad: x.ad, ne: x.ne });
      vur = x.yeni;
      ne = `<p>${x.ne}</p><p class="k1-kck">${ayni ? '✓ Yeni devre baştan çözüldü: istenen değer ilk devredekiyle aynı.' : 'İstenen değer değişti.'}</p>`;
      goster();
    }
    function goster(yasak) {
      const q = SORU[k];
      const s = son();
      const b = bitis(s);
      const odak = hm.contains(document.activeElement);
      sahne.innerHTML = ciz(s, q.bi, q.ist, vur);
      sahne.classList.toggle('hata', !!yasak);
      ac.innerHTML = ne + (b ? `<p class="k12-son">${sonHesap(s, q.bi, q.ist)}</p>` : '');
      hm.innerHTML = '';
      const hs = b ? [] : hamleler(s, q.bi, q.ist);
      hb.textContent = b ? 'Bitti. Baştan başla ya da başka bir soru seç.' : 'Yapabileceğin hamleler';
      hs.forEach((x) => {
        const bt = D.dugme(hm, x.ad, () => yap(x));
        const goz = (l) => (sahne.innerHTML = ciz(s, q.bi, q.ist, l));
        bt.onmouseenter = bt.onfocus = () => goz(x.vur);
        bt.onmouseleave = bt.onblur = () => bt.isConnected && goz(vur);
      });
      bO.disabled = !!b;
      bG.disabled = gec.length < 2;
      def.innerHTML = gec.slice(1).map((g) => `<li>${V.esc(g.ad)}</li>`).join('');
      def.hidden = gec.length < 2;
      if (odak) (hm.querySelector('button') || bB).focus({ preventScroll: true });
    }
    bas();
  };

  // ---------------------------------------------------------------- 4) iç güç
  V.reg.kdGuc = function (host) {
    const c = D.kart(host, 'Dönüşümden önce ve sonra güçler', 'k12');
    const [sol, sag] = cift(c);
    const kay = el('div', 'k1-kaylar tek');
    const ac = D.canli();
    ac.classList.add('k12-ac');
    let rl = 4;
    const k = D.kaydir(kay, 'Yük', { min: 0, max: 21, step: 1, val: 4, yaz: (x) => (x > 20 ? 'açık devre' : x === 0 ? '0 kΩ (tel)' : say(x) + ' kΩ') }, (x) => ((rl = x > 20 ? null : x), git()));
    const r = el('div', 'viz-row k1-sat');
    [['Tel', 0], ['1 kΩ', 1], ['4 kΩ', 4], ['Açık uç', 21]].forEach(([t, x]) => D.dugme(r, t, () => (k.set(x), (rl = x > 20 ? null : x), git())));
    c.append(kay, r, ac);
    function git() {
      const e = esdeger(10, 1, rl);
      const cub = (d) => {
        const s = (ad, p, cl) => `<div class="k1-cs"><span>${ad}</span><div class="k1-ct"><i class="${cl}" style="width:${p}%"></i></div><b>${say(p)} mW</b></div>`;
        return `<div class="k1-cub">${s('Kaynak verir', d.pk, 'ak')}${s('1 kΩ harcar', d.pr, 'pa')}${s('Yük çeker', d.py, 'k12-yc')}</div>`;
      };
      sol[0].innerHTML = kutu('V', 10, 1, rl, e.s);
      sag[0].innerHTML = kutu('I', 10, 1, rl, e.p);
      sol[1].innerHTML = cub(e.s);
      sag[1].innerHTML = cub(e.p);
      const t = rl == null ? 'Uçlar açık. Solda akım yok, hiç güç harcanmıyor. Sağda 10 mA sürekli 1 kΩ\'dan dönüyor ve kaynak 100 mW veriyor. Dışarıya ikisi de 0 mW çıkarıyor.'
        : rl === 0 ? 'Uçlar telle birleşik. Bu kez tersi oldu: solda 10 mA seri dirençten geçiyor, 100 mW harcanıyor. Sağda gerilim 0, kaynak güç vermiyor. Telde güç 0.'
        : rl === 1 ? 'Yük R\'ye eşit. Kaynakların gücü yalnız bu yükte eşit çıkıyor: 50 ve 50 mW. Bu bir rastlantı, genel kural değil.'
        : `Yükün çektiği güç iki tarafta da ${say(e.s.py)} mW. Kaynakların verdiği güç ise farklı: ${say(e.s.pk)} ve ${say(e.p.pk)} mW. Fark tamamen 1 kΩ'un içinde kalıyor.`;
      ac.innerHTML = `<p>${t}</p><p class="k1-kck">Her iki tarafta da verilen güç, harcanan ile yükün çektiğinin toplamına eşittir.</p>`;
    }
    git();
  };

  V.konu12 = { esdeger, SORU, deger, hamleler, oneri, bitis, soruKur, rastgele };
})();

/* Konu 13 arayüzleri: fzDonen, fzFark, fzCevir, fzRLC, fzTopla, fzAntrenman */
(function () {
  'use strict';
  const V = window.BZV;
  const D = V.D;
  const el = V.el;
  const say = D.say;
  const RD = Math.PI / 180;

  // ---------------------------------------------------------------- hesap (dogrula/konu13.py sınar)
  // Açıyı (−180°, 180°] aralığına getirir
  const norm = (a) => {
    a = ((a % 360) + 360) % 360;
    return a > 180 + 1e-9 ? a - 360 : a;
  };
  const kut = (a, b) => [Math.hypot(a, b), Math.hypot(a, b) < 1e-9 ? 0 : norm(Math.atan2(b, a) / RD)];
  const dik = (r, t) => [r * Math.cos(t * RD), r * Math.sin(t * RD)].map((x) => (Math.abs(x) < 1e-9 ? 0 : x));
  // Yazılışın kosinüse çevrilirken açıya eklediği miktar
  const YAZ = {
    cos: { on: '', f: 'cos', ek: 0, n: 'Zaten artı kosinüs. Açı olduğu gibi okunur.' },
    sin: { on: '', f: 'sin', ek: -90, n: 'sin x = cos(x − 90°) olduğu için açıdan 90° çıkarılır.' },
    ncos: { on: '−', f: 'cos', ek: 180, n: 'Baştaki eksi, dalgayı ters çevirir: açıya 180° eklenir ya da çıkarılır.' },
    nsin: { on: '−', f: 'sin', ek: 90, n: 'Önce sinüs için −90°, sonra eksi için +180°: toplam +90°.' },
  };
  const fazAci = (y, t) => norm(t + YAZ[y].ek);
  // R, L, C: akım fazörü [genlik, açı]
  const akim = (e, w, x, vm, tv) => (e === 'R' ? [vm / x, tv] : e === 'L' ? [vm / (w * x), norm(tv - 90)] : [vm * w * x, norm(tv + 90)]);
  const topla = (a, ta, b, tb) => {
    const p = dik(a, ta);
    const q = dik(b, tb);
    return { p, q, s: [p[0] + q[0], p[1] + q[1]], k: kut(p[0] + q[0], p[1] + q[1]) };
  };
  const ac = (t) => say(t, 2) + '°';
  const isr = (t, b) => (t < 0 ? ' − ' : ' + ') + say(Math.abs(t), b); // " + 20" / " − 75"
  const fz = (r, t, b) => `${say(r)}∠${ac(t)}${b ? ' ' + b : ''}`;
  const zmn = (r, w, t, f) => `${say(r)} ${f || 'cos'}(${w}t${t ? isr(t) + '°' : ''})`;
  const kar = (a, b) => `${say(a)}${b < 0 ? ' − ' : ' + '}j${say(Math.abs(b))}`;

  // Antrenman sorusu. r: rastgele sayı üreteci [0, 1)
  function soruUret(r) {
    const sec = (a) => a[Math.floor(r() * a.length)];
    const A = sec([2, 4, 5, 6, 8, 10, 12, 15, 20, 24]);
    const w = sec([100, 314, 377, 500]);
    const t = sec([10, 15, 20, 25, 30, 35, 40, 50, 60, 70, 75]) * sec([1, -1]);
    const tip = sec(['faz', 'faz', 'zaman', 'L', 'C']);
    let soru, dogru, yanlis, neden;
    if (tip === 'faz') {
      const y = sec(['cos', 'sin', 'sin', 'ncos', 'nsin']);
      const d = fazAci(y, t);
      soru = `v(t) = ${YAZ[y].on}${zmn(A, w, t, YAZ[y].f)} V gerilimini fazör olarak yaz.`;
      dogru = [fz(A, d, 'V'), `${YAZ[y].n} ${ac(t)}${YAZ[y].ek ? isr(YAZ[y].ek) + '°' : ''}${norm(t + YAZ[y].ek) !== t + YAZ[y].ek ? ' = ' + ac(t + YAZ[y].ek) + ', bu da ' + ac(d) + ' demektir' : ' = ' + ac(d)}.`];
      yanlis = [[t, 'Fonksiyonun türüne ya da baştaki eksiye bakılmamış, açı olduğu gibi alınmış.'], [t - 90, 'Yalnız sinüs dönüşümü yapılmış; bu yazılış için gereken düzeltme bu değil.'], [t + 90, 'Açıya 90° eklenmiş; bu yazılışta gereken düzeltme bu değil.'], [t + 180, 'Eksi işareti olmayan bir dalgaya 180° eklenmiş ya da sinüs dönüşümü unutulmuş.'], [-t, 'Açının işareti ters alınmış.']].map(([a, n]) => [fz(A, norm(a), 'V'), n]);
    } else if (tip === 'zaman') {
      soru = `ω = ${w} rad/s. I = ${fz(A, t, 'A')} fazörünü zaman domenine çevir.`;
      dogru = [`${zmn(A, w, t)} A`, 'Genlik başa, açı işaretiyle birlikte kosinüsün içine yazılır. ωt terimi geri konur.'];
      yanlis = [[`${zmn(A, w, -t)} A`, 'Açının işareti değişmiş. Fazördeki işaret aynen taşınır.'], [`${zmn(A, w, t, 'sin')} A`, 'Fazörün karşılığı kosinüstür. Sinüs yazılırsa dalga 90° kayar.'], [`${zmn(A, w, norm(t - 90))} A`, '90° yalnız sinüsten kosinüse geçerken çıkarılır. Burada sinüs yok.']];
    } else {
      const L = tip === 'L';
      const d = norm(L ? t - 90 : t + 90);
      soru = `Bir ${L ? 'bobinin' : 'kondansatörün'} gerilimi ${fz(A, t, 'V')}. Akımın açısı kaç derecedir?`;
      dogru = [ac(d), L ? `Bobinde gerilim 90° önde, yani akım 90° geride: ${ac(t)} − 90° = ${ac(t - 90)}${d !== t - 90 ? ', bu da ' + ac(d) + ' demektir' : ''}.` : `Kondansatörde akım 90° önde: ${ac(t)} + 90° = ${ac(t + 90)}${d !== t + 90 ? ', bu da ' + ac(d) + ' demektir' : ''}.`];
      yanlis = [[ac(t), 'Bu, direnç için doğru olurdu. Dirençte faz farkı yoktur.'], [ac(norm(L ? t + 90 : t - 90)), `Bu, ${L ? 'kondansatör' : 'bobin'} için doğru olurdu.`], [ac(norm(t + 180)), 'Hiçbir tek R, L ya da C elemanı 180° fark oluşturmaz.']];
    }
    const gor = new Set([dogru[0]]);
    const sik = [{ y: dogru[0], n: dogru[1], d: true }];
    yanlis.sort(() => r() - 0.5).forEach(([y, n]) => {
      if (sik.length < 4 && !gor.has(y)) {
        gor.add(y);
        sik.push({ y, n, d: false });
      }
    });
    return { tip, soru, sik: sik.sort(() => r() - 0.5) };
  }
  V.konu13 = { norm, kut, dik, fazAci, akim, topla, soruUret };

  // ---------------------------------------------------------------- çizim
  const S = (n) => n.toFixed(1);
  function ucOk(x1, y1, x2, y2, c, cls) {
    const L = Math.hypot(x2 - x1, y2 - y1);
    if (L < 2) return `<circle class="d-${c}" cx="${S(x1)}" cy="${S(y1)}" r="3.5"/>`;
    const a = Math.atan2(y2 - y1, x2 - x1);
    const b = Math.min(12, L * 0.6);
    return (
      `<path class="ftel s-${c} ${cls || ''}" d="M${S(x1)},${S(y1)} L${S(x2 - Math.cos(a) * b * 0.8)},${S(y2 - Math.sin(a) * b * 0.8)}"/>` +
      `<path class="d-${c}" d="M0,0 L${-b},${b * 0.45} L${-b},${-b * 0.45} Z" transform="translate(${S(x2)},${S(y2)}) rotate(${S(a / RD)})"/>`
    );
  }
  // 0'dan açıya (derece) yay; matematik yönü (saat yönünün tersi artı)
  function yay(x, y, r, a0, a1, c) {
    if (Math.abs(a1 - a0) < 3) return '';
    let p = '';
    const n = Math.ceil(Math.abs(a1 - a0) / 6);
    for (let i = 0; i <= n; i++) {
      const a = (a0 + ((a1 - a0) * i) / n) * RD;
      p += (i ? 'L' : 'M') + S(x + r * Math.cos(a)) + ',' + S(y - r * Math.sin(a));
    }
    return `<path class="yay s-${c}" d="${p}"/>`;
  }
  // Karmaşık düzlem: merkez (120,120), yarıçap 100 = birim. ok: [{r (0-1), t, c, ad, kes, x0, y0}]
  const M = 120;
  function duzlem(oklar, o) {
    o = o || {};
    let s = `<circle class="cem" cx="${M}" cy="${M}" r="88"/><path class="ek" d="M8,${M} H232 M${M},232 V8"/>`;
    s += D.yazi(214, M + 14, o.x || 'gerçek', 'dv-k', 'start') + D.yazi(M + 7, 13, o.y || 'j', 'dv-k', 'start');
    s += o.alt || '';
    oklar.forEach((k) => {
      const [dx, dy] = dik(k.r * 88, k.t);
      const x0 = M + (k.x0 || 0) * 88;
      const y0 = M - (k.y0 || 0) * 88;
      s += ucOk(x0, y0, x0 + dx, y0 - dy, k.c, k.kes ? 'kes' : '');
      if (k.ad) {
        const g = k.r * 88 + 13;
        const [ex, ey] = k.orta ? [dx / 2 - 14 * Math.sin(-k.t * RD) * -1, dy / 2 - 14 * Math.cos(k.t * RD)] : dik(g, k.t);
        s += D.yazi(S(Math.max(12, Math.min(228, x0 + ex))), S(Math.max(12, Math.min(228, y0 - ey))), k.ad, 'kal d-' + k.c);
      }
    });
    return D.svg(258, 240, s + (o.ust || ''), o.etk || 'Karmaşık düzlemde fazörler');
  }
  // Dalga alanı: x 34–356 = 0–dmax derece, orta 95, yarı yükseklik 74. e: [{r (0-1), t, c, kes}]
  const X = (d, mx) => 34 + (322 * d) / mx;
  const Y = (v) => 95 - 74 * v;
  function dalga(e, o) {
    const mx = o.mx || 720;
    let s = `<path class="izg" d="M34,${Y(1)} H356 M34,${Y(-1)} H356"/><path class="ek" d="M34,10 V182 M34,95 H362"/>` + D.ok(364, 95, 'sag', 'soluk');
    for (let d = 90; d <= mx; d += 90) {
      s += `<path class="ek" d="M${S(X(d, mx))},92 v6"/>`;
      if (d % (mx > 400 ? 180 : 90) === 0) s += D.yazi(S(X(d, mx)), 190, d + '°', 'dv-k');
    }
    s += D.yazi(29, 95, '0', 'dv-k', 'end') + D.yazi(374, 95, o.ex || 'ωt', 'dv-k', 'start');
    e.forEach((k) => {
      let p = '';
      for (let d = 0; d <= mx; d += 5) p += (d ? 'L' : 'M') + S(X(d, mx)) + ',' + S(Y(k.r * Math.cos((d + k.t) * RD)));
      s += `<path class="dlg s-${k.c} ${k.kes ? 'kes' : ''}" d="${p}"/>`;
    });
    if (o.im != null) {
      const x = S(X(o.im, mx));
      s += `<path class="ims" d="M${x},12 V180"/>`;
      e.forEach((k) => {
        const y = Y(k.r * Math.cos((o.im + k.t) * RD));
        s += `<circle class="dv-nok d-${k.c}" cx="${x}" cy="${S(y)}" r="5.5"/>`;
      });
    }
    return D.svg(394, 200, s + (o.ust || ''), o.etk || 'Dalga şekilleri');
  }
  // ωt = −θ'dan sonraki ilk tepe (0..360)
  const tepe = (t) => (((-t % 360) + 360) % 360);

  // Zaman düğmesi: oynat / durdur; hareket azaltma açıksa tek adım
  function saat(ust, ilerle, adim, canli) {
    let id = 0;
    const b = D.dugme(ust, D.azalt() ? adim + '° ilerle' : 'Döndür', () => {
      if (D.azalt()) return ilerle(adim);
      if (id) return dur();
      b.textContent = 'Durdur';
      canli.setAttribute('aria-live', 'off');
      id = setInterval(() => (b.isConnected ? ilerle(2) : dur()), 40);
    }, 'primary');
    function dur() {
      if (!id) return;
      clearInterval(id);
      id = 0;
      b.textContent = 'Döndür';
      canli.setAttribute('aria-live', 'polite');
    }
    return dur;
  }

  // ---------------------------------------------------------------- 1) dönen ok ve dalga
  V.reg.fzDonen = function (host) {
    const c = D.kart(host, 'Dönen ok ve kosinüs dalgası', 'k13');
    let A = 8;
    let t = 60;
    let w = 0;
    const sahne = el('div', 'viz-stage k1-sahne');
    const g = el('div', 'k13-cift');
    const sol = el('div');
    const sag = el('div');
    g.append(sol, sag);
    sahne.append(g);
    const acik = D.canli();
    const kay = el('div', 'k1-kaylar');
    const r = el('div', 'viz-row k1-sat');
    c.append(sahne, acik, kay, r);
    const kw = D.kaydir(kay, 'Dönme ωt', { min: 0, max: 720, step: 1, val: 0, yaz: (v) => say(v) + '°' }, (v) => {
      dur();
      w = v;
      ciz();
    });
    D.kaydir(kay, 'Genlik A', { min: 1, max: 10, val: 8, yaz: (v) => say(v) + ' V' }, (v) => {
      A = v;
      ciz();
    });
    D.kaydir(kay, 'Faz açısı θ', { min: -180, max: 180, step: 5, val: 60, yaz: ac }, (v) => {
      t = v;
      ciz();
    });
    const dur = saat(r, (d) => {
      w = w + d > 720 ? w + d - 720 : w + d;
      kw.set(w);
      ciz();
    }, 30, acik);
    D.dugme(r, 't = 0’a dön (fazör)', () => {
      dur();
      w = 0;
      kw.set(0);
      ciz();
    }, 'primary-soft');
    function ciz() {
      const top = w + t;
      const v = A * Math.cos(top * RD);
      const p = v * 8.8;
      const uc = dik(A * 8.8, top);
      const alt =
        yay(M, M, 26, 0, t, 'y') +
        `<path class="ims" d="M${S(M + uc[0])},${S(M - uc[1])} V${M}"/><path class="golge s-t" d="M${M},${M} H${S(M + p)}"/>`;
      sol.innerHTML = duzlem([...(w % 360 ? [{ r: A / 10, t, c: 'y', kes: 1 }] : []), { r: A / 10, t: top, c: 'v' }], {
        alt,
        ust: Math.abs(p) > 14 ? D.yazi(S(M + p / 2), uc[1] >= 0 ? M + 16 : M - 16, 'gölge', 'dv-k d-t') : '',
        etk: `Ok ${say(((top % 360) + 360) % 360)} derecede, gölgesi ${say(v)} V`,
      });
      const x = S(X(w, 720));
      sag.innerHTML = dalga([{ r: A / 10, t, c: 'v' }], {
        im: w,
        ust: `<path class="golge s-t" d="M${x},95 V${S(Y(v / 10))}"/><circle class="dv-nok d-v" cx="${x}" cy="${S(Y(v / 10))}" r="5.5"/>` + D.yazi(38, 14, '10 V', 'dv-k', 'start'),
        etk: `v(t) dalgası, ωt = ${w} derecede ${say(v)} V`,
      });
      const td = ((top % 360) + 360) % 360;
      const yer = Math.abs(v) < 0.02 ? 'Ok tam dikey, gölgesi yok: dalga sıfırdan geçiyor.' : v > 0 ? 'Ok sağ yarıda, gölge artı yönde: dalga eksenin üstünde.' : 'Ok sol yarıda, gölge eksi yönde: dalga eksenin altında.';
      acik.innerHTML =
        `<p class="k1-h">v = A · cos(ωt + θ) = ${say(A)} · cos(${say(w)}°${isr(t)}°) = ${say(A)} · cos(${say(top)}°) = <b class="r-t">${say(v)} V</b></p>` +
        `<p>Okun boyu genlik (${say(A)} V), yatay eksendeki <b class="r-t">gölgesi</b> o andaki gerilim. İki resimdeki yeşil çubuk aynı uzunlukta. ${yer}</p>` +
        (w % 360
          ? `<p class="k1-not">Ok ${say(td)}° konumunda. Kesikli ok başlangıç konumudur. Her tur sonunda ok aynı yere döner; saklamaya değer bilgi yalnız başlangıçtaki boy ve açıdır: <b>${fz(A, t, 'V')}</b>.</p>`
          : `<p class="k1-not">Ok tam başlangıç konumunda. İşte <b>fazör</b> budur: V = <b>${fz(A, t, 'V')}</b>. ${t > 0 ? `Dalga tepesine ωt = 0’dan <b>önce</b> varmıştır, çünkü ok ${say(t)}° ileriden başladı.` : t < 0 ? `Dalga ilk tepesine ωt = ${say(-t)}° olunca, yani <b>sonra</b> varır.` : 'Açı 0° olduğu için dalga tam tepeden başlar.'}</p>`);
    }
    ciz();
  };

  // ---------------------------------------------------------------- 2) faz farkı ve yazılış
  V.reg.fzFark = function (host) {
    const c = D.kart(host, 'İki dalga arasındaki faz farkı', 'k13');
    const s = { ya: 'cos', yb: 'cos', a: 60, b: 20, f: 50 };
    const L = [['cos', 'cos'], ['sin', 'sin'], ['ncos', '−cos'], ['nsin', '−sin']];
    const u1 = el('div', 'k13-ust', '<span>v(t) yazılışı</span>');
    const u2 = el('div', 'k13-ust', '<span>i(t) yazılışı</span>');
    c.append(u1, u2);
    D.secim(u1, 'Gerilimin yazılışı', L, 'cos', (k) => ((s.ya = k), ciz()));
    D.secim(u2, 'Akımın yazılışı', L, 'cos', (k) => ((s.yb = k), ciz()));
    const sahne = el('div', 'viz-stage k1-sahne');
    const g = el('div', 'k13-cift');
    const sol = el('div');
    const sag = el('div');
    g.append(sol, sag);
    sahne.append(g);
    const acik = D.canli();
    const kay = el('div', 'k1-kaylar');
    c.append(sahne, acik, kay);
    const kd = (ad, k) => D.kaydir(kay, ad, { min: -180, max: 180, step: 5, val: s[k], yaz: ac }, (v) => ((s[k] = v), ciz()));
    kd('v(t) içindeki açı', 'a');
    kd('i(t) içindeki açı', 'b');
    D.kaydir(kay, 'Frekans f', { min: 10, max: 100, step: 10, val: 50, yaz: (v) => v + ' Hz' }, (v) => ((s.f = v), ciz()));
    function ciz() {
      const tv = fazAci(s.ya, s.a);
      const ti = fazAci(s.yb, s.b);
      const f = norm(tv - ti);
      const m = Math.abs(f);
      const T = 1000 / s.f;
      sol.innerHTML = duzlem([{ r: 1, t: tv, c: 'v', ad: 'V' }, { r: 0.68, t: ti, c: 'i', ad: 'I' }], { alt: yay(M, M, 34, ti, ti + f, 'g'), etk: `V fazörü ${say(tv)} derecede, I fazörü ${say(ti)} derecede` });
      // önce gelen tepe ile geride kalanın tepesi
      const on = f >= 0 ? tv : ti;
      const p1 = tepe(on);
      const p2 = p1 + m;
      const c1 = f >= 0 ? 'v' : 'i';
      const c2 = f >= 0 ? 'i' : 'v';
      const y1 = f >= 0 ? Y(1) : Y(0.68);
      const y2 = f >= 0 ? Y(0.68) : Y(1);
      const xa = S(X(p1, 720));
      const xb = S(X(p2, 720));
      const ust =
        `<path class="ims" d="M${xa},${S(y1)} V12 M${xb},${S(y2)} V12"/><circle class="dv-nok d-${c1}" cx="${xa}" cy="${S(y1)}" r="5"/><circle class="dv-nok d-${c2}" cx="${xb}" cy="${S(y2)}" r="5"/>` +
        (m > 0 ? `<path class="golge s-g" style="stroke-width:3" d="M${xa},12 H${xb}"/>` + D.yazi(S((+xa + +xb) / 2), 2, ac(m), 'kal d-g') : '');
      sag.innerHTML = dalga([{ r: 1, t: tv, c: 'v' }, { r: 0.68, t: ti, c: 'i' }], { ust, etk: `v ve i dalgaları, aralarında ${say(m)} derece` });
      const sat = (h, cl, y, a, t) => `<p class="k1-h"><b class="r-${cl}">${h}(t)</b>: ${YAZ[y].on}${YAZ[y].f}(ωt${a ? isr(a) + '°' : ''})${YAZ[y].ek ? ` = cos(ωt${t ? isr(t) + '°' : ''})` : ''} → açı <b class="r-${cl}">${ac(t)}</b>${YAZ[y].ek ? ` <span class="k1-kck">${YAZ[y].n}</span>` : ''}</p>`;
      const hk = !m ? 'Aynı fazda: tepeler aynı anda.' : m === 180 ? 'Zıt fazda: biri tepedeyken öbürü çukurda.' : f > 0 ? `Gerilim ${say(m)}° önde.` : `Akım ${say(m)}° önde.`;
      acik.innerHTML =
        `<p class="k1-hukum">${hk}</p>` + sat('v', 'v', s.ya, s.a, tv) + sat('i', 'i', s.yb, s.b, ti) +
        `<p class="k1-h">Fark = θ<sub>v</sub> − θ<sub>i</sub> = ${ac(tv)} − ${ti < 0 ? `(${ac(ti)})` : ac(ti)} = ${ac(tv - ti)}${tv - ti !== f ? ` → 360° ${tv - ti > 0 ? 'çıkar' : 'ekle'} → ${ac(f)}` : ''}</p>` +
        `<p class="k1-not">${m && m !== 180 ? `Önde olan dalga tepesine <b>daha erken</b> varır, yani grafikte <b>solda</b>dır. Süre olarak: (${say(m)} / 360) · ${say(T)} ms = ${say((m / 360) * T)} ms erken. Frekansı değiştirirsen süre değişir, açı değişmez.` : m ? 'Tam 180° farkta “hangisi önde” sorusunun tek cevabı yoktur.' : 'Açılar eşit olunca fazörler üst üste gelir. Boyları farklı olabilir, bu faz farkı değildir.'}</p>`;
    }
    ciz();
  };

  // ---------------------------------------------------------------- 3) dikdörtgen ↔ kutupsal
  V.reg.fzCevir = function (host) {
    const c = D.kart(host, 'Dikdörtgen ve kutupsal biçim dönüştürücü', 'k13');
    let kip = 'dik';
    let a = -3;
    let b = 4;
    let R = 5;
    let T = 125;
    let son = '';
    D.secim(c, 'Dönüşüm yönü', [['dik', 'a + jb → A∠θ'], ['kut', 'A∠θ → a + jb']], 'dik', (k) => {
      kip = k;
      son = '';
      if (k === 'kut') {
        const [r, t] = kut(a, b);
        R = Math.min(12, Math.max(0, Math.round(r * 2) / 2));
        T = Math.round(t / 5) * 5;
        kr.set(R);
        kt.set(T);
      } else {
        [a, b] = dik(R, T).map((x) => Math.max(-9, Math.min(9, Math.round(x))));
        ka.set(a);
        kb.set(b);
      }
      goster();
      ciz();
    });
    const g = el('div', 'k1-iki');
    const sol = el('div', 'viz-stage k1-sahne');
    const sag = D.canli();
    g.append(sol, sag);
    const kay = el('div', 'k1-kaylar');
    const r1 = el('div', 'viz-row k1-sat');
    const r2 = el('div', 'viz-row k1-sat');
    c.append(g, kay, r1, r2);
    const kd = (ad, o, fn) => D.kaydir(kay, ad, o, (v) => (fn(v), (son = ''), ciz()));
    const ka = kd('Gerçek kısım a', { min: -9, max: 9, val: a, yaz: (v) => say(v) }, (v) => (a = v));
    const kb = kd('Sanal kısım b', { min: -9, max: 9, val: b, yaz: (v) => say(v) }, (v) => (b = v));
    const kr = kd('Büyüklük A', { min: 0, max: 12, step: 0.5, val: R, yaz: (v) => say(v) }, (v) => (R = v));
    const kt = kd('Açı θ', { min: -180, max: 180, step: 5, val: T, yaz: ac }, (v) => (T = v));
    const goster = () => [[ka, 'dik'], [kb, 'dik'], [kr, 'kut'], [kt, 'kut']].forEach(([k, x]) => (k.el.hidden = kip !== x));
    r1.append(el('span', 'viz-lbl', 'Dört bölge'));
    const ata = (x, y, n) => {
      if (kip === 'kut') {
        const [r, t] = kut(x, y);
        R = r;
        T = t;
        kr.set(r);
        kt.set(t);
      } else {
        a = x;
        b = y;
        ka.set(x);
        kb.set(y);
      }
      son = n || '';
      ciz();
    };
    [[3, 4], [-3, 4], [-3, -4], [3, -4]].forEach(([x, y]) => D.dugme(r1, kar(x, y), () => ata(x, y)));
    r2.append(el('span', 'viz-lbl', 'İşlem uygula'));
    const simdi = () => (kip === 'kut' ? dik(R, T) : [a, b]);
    D.dugme(r2, 'j ile çarp', () => {
      const [x, y] = simdi();
      ata(-y || 0, x, 'j ile çarptın: j = 1∠90° olduğu için uzunluk değişmedi, ok 90° saat yönünün tersine döndü.');
    }, 'primary-soft');
    D.dugme(r2, 'Eşleniğini al', () => {
      const [x, y] = simdi();
      ata(x, -y || 0, 'Eşlenik aldın: yalnız j’li kısmın işareti değişti. Ok yatay eksene göre aynalandı, açı işaret değiştirdi.');
    }, 'primary-soft');
    D.dugme(r2, '−1 ile çarp', () => {
      const [x, y] = simdi();
      ata(-x || 0, -y || 0, '−1 ile çarptın: −1 = 1∠180° olduğu için ok tam ters yöne döndü.');
    }, 'primary-soft');
    function ciz() {
      const [x, y] = simdi();
      const [r, t] = kut(x, y);
      const mx = Math.max(6, Math.ceil(Math.max(r, 1) / 2) * 2);
      const k = 88 / mx;
      const ham = x ? Math.atan(y / x) / RD : null;
      const yan = kip === 'dik' && x < 0;
      const bol = x > 0 && y > 0 ? 1 : x < 0 && y > 0 ? 2 : x < 0 && y < 0 ? 3 : x > 0 && y < 0 ? 4 : 0;
      let alt = '';
      if (bol) alt += `<rect class="bol" x="${bol === 1 || bol === 4 ? M : 12}" y="${bol < 3 ? 12 : M}" width="108" height="108"/>`;
      [[1, 205, 26, 'I'], [2, 35, 26, 'II'], [3, 35, 214, 'III'], [4, 205, 214, 'IV']].forEach(([, p, q, n]) => (alt += D.yazi(p, q, n, 'dv-k')));
      alt += `<path class="ftel s-v" d="M${M},${M} H${S(M + x * k)}"/><path class="ftel s-i" d="M${S(M + x * k)},${M} V${S(M - y * k)}"/>`;
      if (r) alt += yay(M, M, 24, 0, t, 't');
      const oklar = [{ r: r / mx, t, c: 't' }];
      if (yan) oklar.unshift({ r: r / mx, t: ham, c: 'g', kes: 1 });
      let ust = '';
      if (Math.abs(x) * k > 12) ust += D.yazi(S(M + (x * k) / 2), y >= 0 ? M + 15 : M - 15, say(x), 'kal d-v');
      if (Math.abs(y) * k > 12) ust += D.yazi(S(M + x * k + (x < 0 ? -9 : 9)), S(M - (y * k) / 2), (y < 0 ? '−j' : 'j') + say(Math.abs(y)), 'kal d-i', x < 0 ? 'end' : 'start');
      sol.innerHTML = duzlem(oklar, { alt, ust, x: 'gerçek', y: 'sanal (j)', etk: `${kar(x, y)} sayısı, uzunluğu ${say(r)}, açısı ${say(t)} derece` });
      const ad = ['', 'I. bölge', 'II. bölge', 'III. bölge', 'IV. bölge'][bol] || 'eksen üzerinde';
      let h = `<p class="k1-hukum">${kar(x, y)} = ${fz(r, t)}</p>`;
      if (!r) h += '<p>Sıfırın uzunluğu 0, açısı tanımsızdır. Yazmak gerekirse açı 0° alınır.</p>';
      else if (kip === 'dik') {
        h += `<p class="k1-h">A = √(${say(x * x)} + ${say(y * y)}) = √${say(x * x + y * y)} = <b class="r-t">${say(r)}</b></p>`;
        if (x) h += `<p class="k1-h">tan⁻¹(b/a) = tan⁻¹(${say(y / x)}) = <b class="${x < 0 ? 'r-g' : 'r-t'}">${ac(ham)}</b></p>`;
        h += !x
          ? `<p>a = 0 olduğu için b/a hesaplanamaz. Şekle bak: ok tam ${y > 0 ? 'yukarı, θ = 90°' : 'aşağı, θ = −90°'}.</p>`
          : x > 0
            ? `<p>a artı (${ad}): hesap makinesinin verdiği açı doğrudur, düzeltme gerekmez.</p>`
            : `<p>a <b>eksi</b> (${ad}). tan⁻¹ yalnız −90° ile 90° arasında cevap verir ve <b class="r-g">pembe kesikli</b> yanlış oku gösterir. Ok tam ters yönde olduğu için 180° düzelt: ${ac(ham)} ${y >= 0 ? '+' : '−'} 180° = <b class="r-t">${ac(t)}</b>.</p>`;
      } else {
        h += `<p class="k1-h">a = A · cos θ = ${say(R)} · cos(${ac(T)}) = <b class="r-v">${say(x)}</b><br>b = A · sin θ = ${say(R)} · sin(${ac(T)}) = <b class="r-i">${say(y)}</b></p>`;
        h += `<p>Bu yönde bölge düzeltmesi gerekmez. Kosinüs ve sinüs işaretleri kendiliğinden doğru verir: ${bol ? `${ad}de a ${x > 0 ? 'artı' : 'eksi'}, b ${y > 0 ? 'artı' : 'eksi'}.` : 'sayı eksenlerden birinin üzerinde.'}</p>`;
      }
      sag.innerHTML = h + (son ? `<p class="k1-not">${son}</p>` : '');
    }
    goster();
    ciz();
  };

  // ---------------------------------------------------------------- 4) R, L, C'de gerilim ve akım
  V.reg.fzRLC = function (host) {
    const c = D.kart(host, 'Direnç, bobin ve kondansatörde gerilim ile akım', 'k13');
    const E = {
      R: { ad: 'Direnç', b: 'Ω', x: 6, min: 1, max: 20, st: 1, k: 1 },
      L: { ad: 'Bobin', b: 'mH', x: 20, min: 5, max: 100, st: 5, k: 1e-3 },
      C: { ad: 'Kondansatör', b: 'µF', x: 100, min: 10, max: 300, st: 10, k: 1e-6 },
    };
    const s = { e: 'L', vm: 12, tv: 20, w: 377, p: 0 };
    const sec = D.secim(c, 'Eleman', Object.entries(E).map(([k, x]) => [k, x.ad]), 'L', (k) => {
      s.e = k;
      goster();
      ciz();
    });
    const sahne = el('div', 'viz-stage k1-sahne');
    const g = el('div', 'k13-uc');
    const dv = el('div');
    const sol = el('div');
    const sag = el('div');
    g.append(dv, sol, sag);
    sahne.append(g);
    const acik = D.canli();
    const kay = el('div', 'k1-kaylar');
    const r = el('div', 'viz-row k1-sat');
    c.append(sahne, acik, kay, r);
    const kp = D.kaydir(kay, 'Zaman ωt', { min: 0, max: 720, step: 5, val: 0, yaz: (v) => say(v) + '°' }, (v) => (dur(), (s.p = v), ciz()));
    const kv = D.kaydir(kay, 'Gerilim genliği', { min: 2, max: 100, step: 1, val: 12, yaz: (v) => say(v) + ' V' }, (v) => ((s.vm = v), ciz()));
    const kt = D.kaydir(kay, 'Gerilim açısı', { min: -180, max: 180, step: 5, val: 20, yaz: ac }, (v) => ((s.tv = v), ciz()));
    const kw = D.kaydir(kay, 'Açısal frekans ω', { min: 50, max: 1000, step: 1, val: 377, yaz: (v) => v + ' rad/s' }, (v) => ((s.w = v), ciz()));
    const ke = {};
    Object.entries(E).forEach(([k, x]) => (ke[k] = D.kaydir(kay, x.ad + ' ' + k, { min: x.min, max: x.max, step: x.st, val: x.x, yaz: (v) => say(v) + ' ' + x.b }, (v) => ((x.x = v), ciz()))));
    const goster = () => Object.keys(E).forEach((k) => (ke[k].el.hidden = k !== s.e));
    const dur = saat(r, (d) => {
      s.p = s.p + d > 720 ? s.p + d - 720 : s.p + d;
      kp.set(s.p);
      ciz();
    }, 30, acik);
    const hazir = (ad, e, vm, tv, w, x) => D.dugme(r, ad, () => {
      dur();
      Object.assign(s, { e, vm, tv, w, p: 0 });
      E[e].x = x;
      [[kv, vm], [kt, tv], [kw, w], [ke[e], x], [kp, 0]].forEach(([k, v]) => k.set(v));
      sec(e);
      goster();
      ciz();
    });
    hazir('Soru 13.2 (R)', 'R', 24, 75, 377, 6);
    hazir('Soru 13.4 (L)', 'L', 12, 20, 377, 20);
    hazir('Soru 13.5 (C)', 'C', 100, 15, 314, 100);
    function ciz() {
      const x = E[s.e];
      const [im, ti] = akim(s.e, s.w, x.x * x.k, s.vm, s.tv);
      const v = Math.cos((s.p + s.tv) * RD);
      const i = Math.cos((s.p + ti) * RD);
      const N = [[60, 40], [170, 40], [170, 180], [60, 180], [60, 40]];
      let o = D.tel(N) + D.yuk(i < 0 ? N.slice().reverse() : N, Math.abs(i) < 0.05 ? 0 : 8 + 50 * Math.abs(i));
      o += D.acKaynak(60, 110, { cls: 'dolu' });
      o += s.e === 'R' ? D.direnc(170, 110, { dik: true }) : s.e === 'L' ? D.bobin(170, 110) : D.kondansator(170, 110);
      o += D.yazi(196, 110, say(x.x) + ' ' + x.b, '', 'start');
      o += Math.abs(i) < 0.05 ? D.yazi(115, 20, 'i = 0', 'kal d-i') : D.ok(115, 40, i < 0 ? 'sol' : 'sag') + D.yazi(115, 20, 'i', 'kal d-i');
      o += D.yazi(30, 110, 'v', 'kal d-v');
      dv.innerHTML = D.svg(262, 215, o, `AC kaynak ve ${x.ad.toLowerCase()}, ${say(x.x)} ${x.b}`);
      const f = norm(s.tv - ti);
      sol.innerHTML = duzlem([{ r: 1, t: s.tv, c: 'v', ad: 'V' }, { r: 0.68, t: ti, c: 'i', ad: 'I' }], { alt: yay(M, M, 32, ti, ti + f, 'g'), etk: `V ${say(s.tv)} derecede, I ${say(ti)} derecede` });
      sag.innerHTML = dalga([{ r: 1, t: s.tv, c: 'v' }, { r: 0.68, t: ti, c: 'i' }], { im: s.p, ust: D.yazi(300, 6, 'v(t)', 'kal d-v', 'start') + D.yazi(334, 6, 'i(t)', 'kal d-i', 'start'), etk: 'Gerilim ve akım dalgaları' });
      const xl = s.w * x.x * x.k;
      const hes = {
        R: `I = V / R = ${fz(s.vm, s.tv)} / ${say(x.x)}∠0° = <b class="r-i">${fz(im, ti, 'A')}</b>`,
        L: `ωL = ${s.w} · ${say(x.x * x.k, 3)} = ${say(xl)} Ω<br>I = V / (jωL) = ${fz(s.vm, s.tv)} / ${say(xl)}∠90° = <b class="r-i">${fz(im, ti, 'A')}</b>`,
        C: `ωC = ${s.w} · ${say(x.x * x.k, 6)} = ${say(xl, 5)} S<br>I = jωC · V = ${say(xl, 5)}∠90° · ${fz(s.vm, s.tv)} = <b class="r-i">${fz(im, ti, 'A')}</b>`,
      }[s.e];
      const an = Math.abs(i) > 0.995 ? 'tepe' : Math.abs(i) < 0.09 ? 'sifir' : 'ara';
      const sv = Math.abs(v) > 0.995 ? 'tepe' : Math.abs(v) < 0.09 ? 'sifir' : 'ara';
      const neden = {
        R: 'Direncin belleği yoktur: her anda i = v / R. Gerilim büyüyünce akım o anda büyür, sıfır olunca o anda sıfır olur. Bu yüzden <b>faz farkı yok</b>.',
        L: 'Bobinin gerilimi akımın kendisine değil, <b>değişme hızına</b> bağlıdır (v = L · di/dt). ' + { tepe: 'Şu anda akım en uçta: bir an ne artıyor ne azalıyor, hızı 0. Bu yüzden gerilim de 0.', sifir: 'Şu anda akım sıfırdan geçiyor ve en hızlı burada değişiyor. Bu yüzden gerilim en büyük değerinde.', ara: `Şu anda akım ${v > 0 ? 'artıyor, bu yüzden gerilim artı' : 'azalıyor, bu yüzden gerilim eksi'}.` }[an] + ' Gerilim tepesine akımdan önce varır: <b>gerilim 90° önde</b>.',
        C: 'Kondansatörün akımı gerilimin kendisine değil, <b>değişme hızına</b> bağlıdır (i = C · dv/dt). ' + { tepe: 'Şu anda gerilim en uçta: bir an ne artıyor ne azalıyor, hızı 0. Bu yüzden akım da 0.', sifir: 'Şu anda gerilim sıfırdan geçiyor ve en hızlı burada değişiyor. Bu yüzden akım en büyük değerinde.', ara: `Şu anda gerilim ${i > 0 ? 'artıyor, bu yüzden akım artı' : 'azalıyor, bu yüzden akım eksi'}.` }[sv] + ' Akım tepesine gerilimden önce varır: <b>akım 90° önde</b>.',
      }[s.e];
      acik.innerHTML =
        `<p class="k1-h">${hes}</p><p class="k1-h">i(t) = ${zmn(im, s.w, ti)} A</p><p class="k1-not">${neden}</p>` +
        '<p class="k1-kck">V ve I okları farklı birimlerde olduğu için boyları karşılaştırılmaz; şekilde açılarına bak.' +
        (s.e === 'R' ? ' ω’yı değiştirirsen dirençte akımın genliği değişmez.' : s.e === 'L' ? ' ω’yı büyütürsen bobinin akımı küçülür.' : ' ω’yı büyütürsen kondansatörün akımı büyür.') + '</p>';
    }
    goster();
    ciz();
  };

  // ---------------------------------------------------------------- 5) fazörle toplama
  V.reg.fzTopla = function (host) {
    const c = D.kart(host, 'İki dalgayı fazörle toplama', 'k13');
    const s = { a: 3, ta: 0, b: 4, tb: -90 };
    const sahne = el('div', 'viz-stage k1-sahne');
    const g = el('div', 'k13-cift');
    const sol = el('div');
    const sag = el('div');
    g.append(sol, sag);
    sahne.append(g);
    const acik = D.canli();
    const kay = el('div', 'k1-kaylar');
    const r = el('div', 'viz-row k1-sat');
    c.append(sahne, acik, kay, r);
    const K = {};
    [['a', 'Birinci genlik'], ['ta', 'Birinci açı'], ['b', 'İkinci genlik'], ['tb', 'İkinci açı']].forEach(([k, ad]) => {
      const t = k[0] === 't';
      K[k] = D.kaydir(kay, ad, { min: t ? -180 : 0, max: t ? 180 : 10, step: t ? 5 : 1, val: s[k], yaz: t ? ac : (v) => say(v) + ' V' }, (v) => ((s[k] = v), ciz()));
    });
    const hz = (ad, o) => D.dugme(r, ad, () => {
      Object.assign(s, o);
      Object.keys(o).forEach((k) => K[k].set(o[k]));
      ciz();
    });
    hz('Aynı faz', { a: 5, ta: 30, b: 4, tb: 30 });
    hz('90° fark (örnek)', { a: 3, ta: 0, b: 4, tb: -90 });
    hz('120° fark', { a: 6, ta: 0, b: 6, tb: 120 });
    hz('Zıt faz', { a: 6, ta: 30, b: 4, tb: -150 });
    function ciz() {
      const q = topla(s.a, s.ta, s.b, s.tb);
      const [R, T] = q.k;
      const mx = Math.max(6, s.a, s.b, R, Math.abs(q.p[0]), Math.abs(q.p[1]));
      sol.innerHTML = duzlem(
        [
          { r: s.a / mx, t: s.ta, c: 'v' },
          { r: s.b / mx, t: s.tb, c: 'i', x0: q.p[0] / mx, y0: q.p[1] / mx },
          { r: R / mx, t: T, c: 't' },
        ],
        { x: '', y: '', etk: `V1 ${say(s.ta)} derecede, V2 onun ucuna eklenmiş, toplam ${say(R)} volt ${say(T)} derece` }
      );
      sag.innerHTML = dalga([{ r: s.a / mx, t: s.ta, c: 'v' }, { r: s.b / mx, t: s.tb, c: 'i' }, { r: R / mx, t: T, c: 't' }], { etk: 'İki dalga ve toplamları' });
      const f = Math.abs(norm(s.ta - s.tb));
      const yz = (p) => (p < 0 ? `(${say(p)})` : say(p));
      acik.innerHTML =
        `<p class="k1-h"><b class="r-v">V<sub>1</sub></b> = ${fz(s.a, s.ta)} = ${kar(...q.p)}<br><b class="r-i">V<sub>2</sub></b> = ${fz(s.b, s.tb)} = ${kar(...q.q)}<br>` +
        `Gerçek: ${say(q.p[0])} + ${yz(q.q[0])} = ${say(q.s[0])} &nbsp; Sanal: ${say(q.p[1])} + ${yz(q.q[1])} = ${say(q.s[1])}<br>` +
        `<b class="r-t">V</b> = ${kar(...q.s)} = <b class="r-t">${fz(R, T, 'V')}</b></p>` +
        `<p class="k1-not">${
          !s.a || !s.b
            ? 'Dalgalardan biri yok, toplam öbürüne eşit.'
            : f < 0.5
              ? `Açılar eşit: oklar aynı doğrultuda uç uca geldi. Genliklerin düz toplanabildiği <b>tek</b> durum budur: ${say(s.a)} + ${say(s.b)} = ${say(R)}.`
              : f > 179.5
                ? `Oklar ters yönde, genlikler birbirinden çıktı: |${say(s.a)} − ${say(s.b)}| = ${say(R)}. Dalgalar birbirini söndürüyor.`
                : `Genlikleri doğrudan toplasaydın ${say(s.a + s.b)} V bulurdun; doğrusu ${say(R)} V. İki dalga tepesine aynı anda varmadığı için tepeler üst üste binmez. Aradaki açı ${say(f)}°.`
        }</p><p class="k1-kck">Toplamın da aynı frekansta bir kosinüs olduğuna dikkat et. Ok çiziminde ikinci ok, birincinin ucundan başlar.</p>`;
    }
    ciz();
  };

  // ---------------------------------------------------------------- 6) antrenman
  V.reg.fzAntrenman = function (host) {
    const c = D.kart(host, 'Fazör antrenmanı', 'k13');
    c.tabIndex = 0;
    const ust = el('div', 'k1-bas', '<b>Doğru şıkkı seç</b><span class="k1-puan"></span>');
    const puan = ust.querySelector('.k1-puan');
    const so = el('p', 'k13-soru');
    const sik = el('div', 'k13-sik');
    const ck = D.canli();
    const r = el('div', 'viz-row k1-sat');
    c.append(ust, so, sik, ck, r);
    let q;
    let d = 0;
    let n = 0;
    let bitti = false;
    const bs = D.dugme(r, 'Sıradaki', yeni, 'primary');
    r.append(el('span', 'viz-hint', 'Kutu seçiliyken 1–4 tuşları ve Enter da çalışır.'));
    function yeni() {
      q = soruUret(Math.random);
      bitti = false;
      so.textContent = q.soru;
      sik.innerHTML = '';
      q.sik.forEach((x, i) => D.dugme(sik, 'ABCD'[i] + ')  ' + x.y, () => cevap(i)));
      ck.innerHTML = `<p>${q.tip === 'faz' ? 'Önce işaretine ve fonksiyonuna bak: artı kosinüs mü?' : q.tip === 'zaman' ? 'Genlik, ωt ve açı nereye yazılıyor?' : 'Hangisi önde: gerilim mi, akım mı?'}</p>`;
      bs.disabled = true;
    }
    function cevap(i) {
      if (bitti || !q.sik[i]) return;
      bitti = true;
      n++;
      const x = q.sik[i];
      if (x.d) d++;
      const dg = q.sik.findIndex((y) => y.d);
      [...sik.children].forEach((b, k) => {
        b.disabled = true;
        if (k === dg) b.classList.add('dgr');
        else if (k === i) b.classList.add('yns');
      });
      ck.innerHTML =
        `<p class="k1-hukum ${x.d ? 'ak' : 'pa'}">${x.d ? 'Doğru' : 'Yanlış'}</p>` +
        (x.d ? '' : `<p>Seçtiğin ${'ABCD'[i]}: ${x.n}</p>`) +
        `<p>Doğrusu ${'ABCD'[dg]}: ${q.sik[dg].n}</p>`;
      puan.textContent = `Doğru: ${d} / ${n}`;
      bs.disabled = false;
      if (sik.contains(document.activeElement) || document.activeElement === document.body) bs.focus({ preventScroll: true });
    }
    c.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = '1234'.indexOf(e.key);
      if (k >= 0) cevap(k);
      else if (e.target === c && (e.key === 'Enter' || e.key === 'ArrowRight') && bitti) yeni();
      else return;
      e.preventDefault();
    });
    yeni();
  };
})();

/* Konu 14 arayüzleri: empFrekans, empUcgen, empBirlestir, empKutu */
(function () {
  'use strict';
  const V = window.BZV;
  const D = V.D;
  const el = V.el;
  const say = D.say;
  const RD = Math.PI / 180;

  // ---------------------------------------------------------------- hesap (dogrula/konu14.py sınar)
  const norm = (a) => {
    a = ((a % 360) + 360) % 360;
    return a > 180 + 1e-9 ? a - 360 : a;
  };
  // [gerçek, sanal] → [büyüklük, açı]
  const kut = ([a, b]) => [Math.hypot(a, b), Math.hypot(a, b) < 1e-9 ? 0 : Math.atan2(b, a) / RD];
  // Eleman empedansı [R, X]. x: ohm, henry ya da farad
  const emp = (e, x, w) => (e === 'R' ? [x, 0] : e === 'L' ? [0, w * x] : [0, -1 / (w * x)]);
  const ters = ([a, b]) => {
    const m = a * a + b * b;
    return [a / m, -b / m + 0];
  };
  const topla = (p, q) => [p[0] + q[0], p[1] + q[1]];
  // Paralelde payda sıfırsa null (açık devre)
  const birlestir = (a, b, m) => {
    const t = topla(a, b);
    if (m === 'seri') return t;
    if (Math.hypot(...t) < 1e-9) return null;
    return ters(topla(ters(a), ters(b)));
  };
  const ac = (t) => say(t, 2) + '°';
  const isr = (t) => (t < 0 ? ' − ' : ' + ') + say(Math.abs(t));
  const fz = (r, t, b) => `${say(r)}∠${ac(t)}${b ? ' ' + b : ''}`;
  // 30 + j40, −j20, j15, 30
  const kar = ([a, b], n) => {
    const o = n == null ? 2 : n;
    const s = (x) => say(Math.abs(x), o);
    const sifir = (x) => Math.abs(x) < 0.5 * Math.pow(10, -o);
    if (sifir(b)) return sifir(a) ? '0' : say(a, o);
    if (sifir(a)) return (b < 0 ? '−' : '') + 'j' + s(b);
    return `${say(a, o)}${b < 0 ? ' − ' : ' + '}j${s(b)}`;
  };
  const elAd = { R: 'direnç', L: 'bobin', C: 'kondansatör' };
  const uF = (c) => say(c * 1e6) + ' µF';
  const mH = (l) => say(l * 1e3) + ' mH';

  // Kutu antrenmanı. r: rastgele sayı üreteci [0, 1)
  function kutuUret(r) {
    const sec = (a) => a[Math.floor(r() * a.length)];
    const tur = sec(['R', 'L', 'C', 'RL', 'RL', 'RC', 'RC']);
    const w = sec([200, 400, 500, 1000, 2000]);
    const [a, b] = sec([[30, 40], [40, 30], [15, 20], [20, 15], [6, 8], [8, 6], [60, 80], [12, 16]]);
    const R = tur[0] === 'R' ? a : 0;
    const X = tur === 'R' ? 0 : tur.endsWith('L') ? b : -b;
    const [z, tz0] = kut([R, X]);
    const tz = +tz0.toFixed(2);
    const im = sec([0.5, 1, 2, 4]);
    const ti = sec([-60, -40, -30, -20, -10, 10, 20, 30, 40, 50]);
    const sin = r() < 0.3;
    const tv = +norm(ti + tz + (sin ? 90 : 0)).toFixed(2);
    // seçenek yazısı: d ohm direnç, x reaktans (işaretli)
    const yaz = (d, x) => [d ? say(d) + ' Ω direnç' : '', x > 0 ? mH(x / w) + ' bobin' : x < 0 ? uF(1 / (w * -x)) + ' kondansatör' : ''].filter(Boolean).join(' + ');
    const q = { tur, w, vm: +(im * z).toFixed(4), tv, im, ti, sin, R, X, z, tz, yaz };
    if (X > 0) q.L = X / w;
    if (X < 0) q.C = 1 / (w * -X);
    const y = [];
    if (sin) {
      const [r2, x2] = [z * Math.cos((tz + 90) * RD), z * Math.sin((tz + 90) * RD)].map((k) => +k.toFixed(2) + 0);
      if (r2 >= 0) y.push([yaz(r2, x2), 'Sinüs kosinüse çevrilmemiş. Açıdan 90° çıkarılmadan bölme yapılmış.']);
    }
    if (X) y.push([yaz(R, -X), X > 0 ? 'Reaktansın işareti ters okunmuş. X artı olduğunda eleman bobindir.' : 'Reaktansın işareti ters okunmuş. X eksi olduğunda eleman kondansatördür.']);
    if (R && X) {
      y.push([yaz(Math.abs(X), Math.sign(X) * R), 'R ile X yer değiştirmiş. R, cos ile; X, sin ile bulunur.']);
      y.push([yaz(z, 0), 'Yalnız büyüklüğe bakılmış, açı farkı unutulmuş. Açı 0° olsaydı direnç olurdu.']);
      y.push([yaz(0, Math.sign(X) * z), 'Açı 90° olsaydı tek reaktans olurdu. Burada fark 90° değil, araya direnç de giriyor.']);
    } else if (X) {
      y.push([yaz(z, 0), 'Dirençte açı farkı 0° olurdu. Burada fark 90°.']);
      y.push([yaz(a, X), 'Direnç de olsaydı açı farkı 90° değil, daha küçük olurdu.']);
      y.push([yaz(0, 2 * X), 'Tür doğru, değer yanlış: ω ile bölme ya da birim çevirme hatası.']);
    } else {
      y.push([yaz(0, z), 'Bobin olsaydı gerilim 90° önde olurdu. Burada açılar eşit.']);
      y.push([yaz(0, -z), 'Kondansatör olsaydı akım 90° önde olurdu. Burada açılar eşit.']);
      y.push([yaz(2 * z, 0), 'Tür doğru, değer yanlış: V genliğini I genliğine böl.']);
    }
    const dogru = yaz(R, X);
    const gor = new Set([dogru]);
    const sik = [{ y: dogru, n: '', d: true }];
    y.forEach(([t, n]) => {
      if (t && sik.length < 4 && !gor.has(t)) {
        gor.add(t);
        sik.push({ y: t, n, d: false });
      }
    });
    q.sik = sik.map((s) => [r(), s]).sort((p, k) => p[0] - k[0]).map((p) => p[1]);
    return q;
  }
  V.konu14 = { emp, birlestir, kutuUret, kut, ters, kar };

  // ---------------------------------------------------------------- çizim
  const S = (n) => (+n).toFixed(1);
  // Ok: c renk harfi (r direnç, x reaktans, z empedans, y admitans, a, b)
  function ucOk(x1, y1, x2, y2, c, cls) {
    const L = Math.hypot(x2 - x1, y2 - y1);
    if (L < 2) return `<circle class="d-${c}" cx="${S(x1)}" cy="${S(y1)}" r="3.5"/>`;
    const a = Math.atan2(y2 - y1, x2 - x1);
    const b = Math.min(12, L * 0.6);
    return (
      `<path class="ftel s-${c} ${cls || ''}" d="M${S(x1)},${S(y1)} L${S(x2 - Math.cos(a) * b * 0.8)},${S(y2 - Math.sin(a) * b * 0.8)}"/>` +
      `<path class="d-${c}" d="M0,0 L${S(-b)},${S(b * 0.45)} L${S(-b)},${S(-b * 0.45)} Z" transform="translate(${S(x2)},${S(y2)}) rotate(${S(a / RD)})"/>`
    );
  }
  function yay(x, y, r, a1, c) {
    if (Math.abs(a1) < 4) return '';
    let p = '';
    const n = Math.ceil(Math.abs(a1) / 6);
    for (let i = 0; i <= n; i++) p += (i ? 'L' : 'M') + S(x + r * Math.cos((a1 * i * RD) / n)) + ',' + S(y - r * Math.sin((a1 * i * RD) / n));
    return `<path class="yay s-${c}" d="${p}"/>`;
  }
  // v ve i dalgaları, iki tam tur
  function dalga(tv, ti, etk) {
    const X = (d) => 26 + (330 * d) / 720;
    const eg = (g, t, c) => {
      let p = '';
      for (let d = 0; d <= 720; d += 6) p += (d ? 'L' : 'M') + S(X(d)) + ',' + S(84 - g * Math.cos((d + t) * RD));
      return `<path class="dlg s-${c}" d="${p}"/>`;
    };
    // birbirine en yakın iki tepe
    const f = norm(tv - ti);
    let pv = ((-tv % 360) + 360) % 360;
    if (pv + f < 0) pv += 360;
    const pi = pv + f;
    let s = `<path class="ek" d="M26,8 V160 M26,84 H362"/>` + D.ok(364, 84, 'sag', 'soluk') + D.yazi(373, 84, 'ωt', 'dv-k', 'start');
    s += eg(62, tv, 'v') + eg(42, ti, 'i');
    if (Math.abs(f) > 3) {
      s += `<path class="ims" d="M${S(X(pv))},16 V84 M${S(X(pi))},16 V84"/><path class="yay s-t" d="M${S(X(pv))},16 H${S(X(pi))}"/>`;
      s += D.yazi(S(Math.max(X(pv), X(pi)) + 6), 13, ac(Math.abs(f)), 'kal d-t', 'start');
    }
    s += D.yazi(70, 172, 'v(t)', 'kal d-v') + D.yazi(120, 172, 'i(t)', 'kal d-i');
    return D.svg(396, 182, s, etk);
  }
  const satir = (t) => `<p class="k1-h">${t}</p>`;
  const not = (t) => `<p class="k1-not">${t}</p>`;

  // ---------------------------------------------------------------- 1) frekans taraması
  const OM = [0, 25, 50, 100, 150, 200, 250, 300, 377, 400, 450, 500, 550, 600, 700, 800, 900, 1000, 1500, 2000, 3000, 5000, 10000];
  V.reg.empFrekans = function (host) {
    const c = D.kart(host, 'Frekans değişince R, L ve C empedansları', 'k14');
    const EL = [['R', 30, 150], ['L', 0.04, 256], ['C', 1e-4, 362]];
    const RL = 10; // lamba direnci
    const VM = 60;
    let k = OM.indexOf(377);
    let once = k;
    const g = el('div', 'k14-iki');
    const sol = el('div', 'viz-stage k1-sahne');
    const sag = el('div', 'viz-stage k1-sahne');
    g.append(sol, sag);
    const kay = el('div', 'k1-kaylar tek');
    const acik = D.canli();
    const r = el('div', 'viz-row k1-sat');
    c.append(g, kay, r, acik);
    const binlik = (x) => (x >= 10000 ? '10 000' : String(x));
    const kd = D.kaydir(kay, 'Açısal frekans ω', { min: 0, max: OM.length - 1, val: k, yaz: (v) => (v ? `${binlik(OM[v])} rad/s (${say(OM[v] / 2 / Math.PI, 0)} Hz)` : '0 (DC)') }, (v) => git(v));
    const git = (v) => {
      once = k;
      k = v;
      kd.set(v);
      ciz();
    };
    [['DC', 0], ['Eşitlik: 500 rad/s', 500], ['Çok yüksek: 10 000 rad/s', 10000]].forEach(([t, w]) => D.dugme(r, t, () => git(OM.indexOf(w))));
    function ciz() {
      const w = OM[k];
      const Z = Object.fromEntries(EL.map(([e, x]) => [e, Math.abs(emp(e, x, w)[e === 'R' ? 0 : 1])]));
      const I = (e) => (isFinite(Z[e]) ? VM / (e === 'R' ? Z.R + RL : Math.hypot(RL, Z[e])) : 0);
      const oz = (z) => (isFinite(z) ? say(z, z < 10 ? 1 : 0) : '∞') + ' Ω';
      let o = D.tel([[44, 206], [44, 34], [362, 34]]) + D.tel([[44, 206], [362, 206]]);
      EL.forEach(([e, , x], n) => {
        o += D.tel([[x, 34], [x, 206]]);
        if (n < 2) o += D.dugum(x, 34) + D.dugum(x, 206);
        const kisa = e !== 'R' && Z[e] <= 1.01;
        const acd = e !== 'R' && Z[e] >= 399;
        const y = 84;
        if (kisa) o += `<rect class="ort" x="${x - 14}" y="${y - 23}" width="28" height="46"/><path class="tkis" d="M${x},${y - 23} V${y + 23}"/>`;
        else if (acd) o += `<rect class="ort" x="${x - 14}" y="${y - 16}" width="28" height="32"/><circle class="dv-dug" cx="${x}" cy="${y - 16}" r="3.4"/><circle class="dv-dug" cx="${x}" cy="${y + 16}" r="3.4"/>`;
        else o += e === 'R' ? D.direnc(x, y, { dik: true }) : e === 'L' ? D.bobin(x, y) : D.kondansator(x, y);
        o += D.yazi(x + 20, y - 10, e === 'R' ? 'R' : `|Z_${e}|`, 'dv-k', 'start') + D.yazi(x + 20, y + 8, oz(Z[e]), 'kal d-' + { R: 'r', L: 'x', C: 't' }[e], 'start');
        if (kisa || acd) o += D.yazi(x + 20, y + 25, kisa ? 'tel gibi' : 'kopuk gibi', 'dv-k', 'start');
        const p = I(e) / (VM / RL);
        o += `<circle class="lam" cx="${x}" cy="158" r="16"/><circle class="isik" cx="${x}" cy="158" r="16" style="fill-opacity:${p.toFixed(3)}"/>`;
        if (p > 0.03) o += `<circle class="hale" cx="${x}" cy="158" r="${S(18 + 9 * p)}" style="stroke-opacity:${(0.65 * p).toFixed(3)}"/>`;
        o += `<path class="lamx" d="M${x - 11},147 L${x + 11},169 M${x + 11},147 L${x - 11},169"/>` + D.yazi(x + 9, 193, say(I(e)) + ' A', '', 'start');
      });
      o += w ? D.acKaynak(44, 120, { cls: 'dolu' }) : D.kaynak(44, 120, 'V', 'yukari', { cls: 'dolu' });
      sol.innerHTML = D.svg(440, 226, o, `Paralel üç kol: direnç ${oz(Z.R)}, bobin ${oz(Z.L)}, kondansatör ${oz(Z.C)}`);
      // grafik
      const X = (q) => 40 + (Math.min(q, 1000) * 280) / 1000;
      const Y = (z) => 186 - (Math.min(z, 60) * 160) / 60;
      let q = `<path class="ek" d="M40,16 V186 H330"/>` + D.yazi(40, 8, '|Z| (Ω)', 'dv-k');
      [20, 40, 60].forEach((z) => (q += `<path class="izg" d="M40,${Y(z)} H320"/>` + D.yazi(34, Y(z), String(z), 'dv-k', 'end')));
      [0, 250, 500, 750, 1000].forEach((z) => (q += D.yazi(X(z), 200, String(z), 'dv-k')));
      q += D.yazi(180, 218, 'ω (rad/s)', 'dv-k');
      let hp = '';
      for (let z = 167; z <= 1000; z += 7) hp += (hp ? 'L' : 'M') + S(X(z)) + ',' + S(Y(1e4 / z));
      q += `<path class="dlg s-r" d="M40,${Y(30)} H320"/><path class="dlg s-x" d="M40,${Y(0)} L320,${Y(40)}"/><path class="dlg s-t" d="${hp}"/>`;
      q += D.yazi(324, Y(30), 'R', 'kal d-r', 'start') + D.yazi(324, Y(40), 'L', 'kal d-x', 'start') + D.yazi(324, Y(10), 'C', 'kal d-t', 'start');
      q += `<path class="ims" d="M${S(X(w))},16 V186"/>`;
      if (w <= 1000)
        [['R', 'r'], ['L', 'x'], ['C', 't']].forEach(([e, cc]) => {
          if (Z[e] <= 60) q += `<circle class="dv-nok d-${cc}" cx="${S(X(w))}" cy="${S(Y(Z[e]))}" r="5.5"/>`;
        });
      sag.innerHTML = D.svg(346, 228, q, `Empedans büyüklükleri grafiği, ω = ${w}`);
      // açıklama
      let m = satir(`|Z<sub>R</sub>| = 30 Ω &nbsp; |Z<sub>L</sub>| = ω · 0,04 = <b class="r-x">${oz(Z.L)}</b> &nbsp; |Z<sub>C</sub>| = 1/(ω · 100 µF) = <b class="r-t">${oz(Z.C)}</b>`);
      if (!w) m += '<p>Kaynak DC. Akım değişmediği için bobin hiç karşı koymaz, düz bir <b>tel</b> gibidir ve lambası en parlak hâldedir. Kondansatör dolmuştur, akım geçirmez, devre orada <b>kopuk</b> gibidir ve lambası söner.</p>';
      else if (w >= 5000) m += '<p>Frekans çok yüksek. Akım bobinde bu kadar hızlı değişemez, bobin kolu neredeyse <b>kopuktur</b>. Kondansatör dolmaya vakit bulamadan boşalır, <b>tel</b> gibi davranır. DC durumunun tam tersi.</p>';
      else if (w === 500) m += '<p>Tam eşitlik noktası: bobin ve kondansatörün büyüklükleri aynı, iki lamba eşit parlak. Açıları yine zıttır: biri +90°, öbürü −90°.</p>';
      else m += `<p>${w < 500 ? 'Düşük frekans bölgesi: kondansatör akımı bobinden daha çok engelliyor' : 'Yüksek frekans bölgesi: bobin akımı kondansatörden daha çok engelliyor'}, bu yüzden ${w < 500 ? 'bobinin' : 'kondansatörün'} lambası daha parlak.</p>`;
      if (k !== once) m += not(k > once ? 'Frekansı artırdın: ω bobinde <b>çarpan</b>, büyüklüğü arttı. Kondansatörde <b>paydada</b>, büyüklüğü azaldı. Dirençte ω yok, lambası hiç değişmedi.' : 'Frekansı azalttın: bobinin büyüklüğü azaldı, kondansatörünki arttı. Dirençte ω yok, lambası hiç değişmedi.');
      if (w > 1000) m += '<p class="k1-kck">Bu frekans grafiğin sağ kenarının dışında kalıyor.</p>';
      acik.innerHTML = m + '<p class="k1-kck">Kaynağın tepe değeri 60 V. Her lambanın direnci 10 Ω ve hesaba katıldı.</p>';
    }
    ciz();
  };

  // ---------------------------------------------------------------- 2) empedans üçgeni
  V.reg.empUcgen = function (host) {
    const c = D.kart(host, 'Seri RLC devresinde empedans üçgeni', 'k14');
    const s = { tur: 'RL', R: 30, L: 100, C: 50, w: 400 };
    let son = '';
    let eski = null;
    const VE = { RL: 'R ve L', RC: 'R ve C', RLC: 'R, L ve C' };
    const sec = D.secim(c, 'Devredeki elemanlar', Object.entries(VE), 'RL', (k) => {
      s.tur = k;
      son = 'tur';
      ciz();
    });
    const g = el('div', 'k14-ucg');
    const dv = el('div', 'viz-stage k1-sahne');
    const uc = el('div', 'viz-stage k1-sahne');
    const dl = el('div', 'viz-stage k1-sahne');
    g.append(uc, dv, dl);
    const kay = el('div', 'k1-kaylar');
    const acik = D.canli();
    const r = el('div', 'viz-row k1-sat');
    c.append(g, kay, r, acik);
    const K = {};
    const kk = (ad, k, o) =>
      (K[k] = D.kaydir(kay, ad, Object.assign({ val: s[k] }, o), (v) => {
        s[k] = v;
        son = k;
        ciz();
      }));
    kk('Direnç R', 'R', { min: 0, max: 100, step: 5, yaz: (v) => v + ' Ω' });
    kk('Bobin L', 'L', { min: 10, max: 200, step: 5, yaz: (v) => v + ' mH' });
    kk('Kondansatör C', 'C', { min: 10, max: 200, step: 5, yaz: (v) => v + ' µF' });
    kk('Açısal frekans ω', 'w', { min: 100, max: 1000, step: 20, yaz: (v) => `${v} rad/s (${say(v / 2 / Math.PI, 0)} Hz)` });
    const ayar = (o) => {
      Object.assign(s, o);
      sec(s.tur);
      Object.keys(K).forEach((k) => K[k].set(s[k]));
      son = '';
      ciz();
    };
    D.dugme(r, '30 + j40', () => ayar({ tur: 'RL', R: 30, L: 100, w: 400 }));
    D.dugme(r, '30 − j40', () => ayar({ tur: 'RC', R: 30, C: 50, w: 500 }));
    D.dugme(r, 'Birbirini götüren', () => ayar({ tur: 'RLC', R: 40, L: 100, C: 40, w: 500 }));
    function ciz() {
      const vL = s.tur.includes('L') && s.tur !== 'RC';
      const vC = s.tur.includes('C');
      K.L.el.hidden = !vL;
      K.C.el.hidden = !vC;
      const XL = vL ? (s.w * s.L) / 1000 : 0;
      const XC = vC ? -1e6 / (s.w * s.C) : 0;
      let X = XL + XC;
      if (Math.abs(X) < 1e-9) X = 0;
      const [z, t] = kut([s.R, X]);
      // devre
      let o = D.tel([[44, 40], [286, 40], [286, 150], [44, 150], [44, 40]]) + D.acKaynak(44, 95, { cls: 'dolu' });
      const yer = [['R', s.R + ' Ω', 'r'], ...(vL ? [['L', 'j' + say(XL, 1) + ' Ω', 'x']] : []), ...(vC ? [['C', '−j' + say(-XC, 1) + ' Ω', 't']] : [])];
      const xs = yer.length === 3 ? [104, 172, 240] : [122, 218];
      yer.forEach(([e, y, cc], n) => {
        o += e === 'R' ? D.direnc(xs[n], 40) : `<g transform="rotate(-90 ${xs[n]} 40)">${e === 'L' ? D.bobin(xs[n], 40) : D.kondansator(xs[n], 40)}</g>`;
        o += D.yazi(xs[n], 14, e, 'dv-k') + D.yazi(xs[n], 72, y, 'kal d-' + cc);
      });
      o += D.ok(180, 150, 'sol') + D.yazi(180, 130, 'akım', 'dv-akim');
      dv.innerHTML = D.svg(310, 172, o, `Seri ${VE[s.tur]} devresi`);
      // üçgen
      const ust = Math.max(0, XL, X, 12);
      const alt = Math.min(0, X, -12);
      const ol = Math.min(150 / Math.max(s.R, 20), 176 / (ust - alt));
      const x0 = 34;
      const y0 = 22 + ust * ol;
      const xr = x0 + s.R * ol;
      let u = `<path class="ek" d="M12,${S(y0)} H282 M${x0},8 V212"/>` + D.yazi(286, y0, 'gerçek', 'dv-k', 'start') + D.yazi(x0 - 7, 12, 'j', 'dv-k', 'end');
      if (s.tur === 'RLC') {
        u += ucOk(xr + 9, y0, xr + 9, y0 - XL * ol, 'x', 'ince') + ucOk(xr + 22, y0 - XL * ol, xr + 22, y0 - X * ol, 't', 'ince');
        u += D.yazi(S(xr + 31), S(y0 - XL * ol + 6), 'X_L = ' + say(XL, 1), 'dv-k d-x', 'start') + D.yazi(S(xr + 31), S(y0 - XL * ol + 24), 'X_C = ' + say(XC, 1), 'dv-k d-t', 'start');
      }
      u += ucOk(x0, y0, xr, y0, 'r');
      if (X) u += ucOk(xr, y0, xr, y0 - X * ol, 'g');
      u += ucOk(x0, y0, xr, y0 - X * ol, 'z');
      if (s.R * ol > 26) u += D.yazi(S((x0 + xr) / 2), S(y0 + (X < 0 ? -13 : 14)), X || !s.R ? 'R' : 'R = |Z|', 'kal d-r');
      if (Math.abs(X) * ol > 18) u += D.yazi(S(xr - 7), S(y0 - (X * ol) / 2 + (X > 0 ? 14 : -14)), 'X', 'kal d-g', 'end');
      if (z * ol > 40 && X) u += D.yazi(S(x0 + (xr - x0) * 0.5 - 8), S(y0 - X * ol * 0.5 + (X > 0 ? -12 : 14)), '|Z|', 'kal d-z', 'end');
      u += yay(x0, y0, Math.min(34, 0.5 * z * ol), t, 'a');
      uc.innerHTML = D.svg(336, 220, u, `Empedans üçgeni: R ${s.R}, X ${say(X, 1)}, büyüklük ${say(z, 1)}, açı ${ac(t)}`);
      dl.innerHTML = dalga(20 + t, 20, `Gerilim ve akım dalgaları, fark ${ac(t)}`);
      // açıklama
      const tur = !X ? 'DİRENÇLİ' : X > 0 ? 'ENDÜKTİF' : 'KAPASİTİF';
      let m = `<p class="k14-huk"><b class="r-r">R = ${s.R}</b> <b class="r-g">X = ${say(X, 1)}</b> <b class="r-z">|Z| = ${say(z, 1)}</b> <b class="r-a">θ<sub>z</sub> = ${say(t, 1)}°</b> <span>${tur}</span></p>`;
      m += satir(`Z = ${kar([s.R, X], 1)} Ω. &nbsp; |Z| = √(${s.R}² + ${say(Math.abs(X), 1)}²) = ${say(z, 1)} Ω`);
      if (!z) m += '<p>Devrede ne direnç ne reaktans kaldı. Empedans sıfır: kaynak kısa devre olur.</p>';
      else if (!X) m += vC && vL ? '<p>X<sub>L</sub> ile X<sub>C</sub> eşit büyüklükte ve zıt işaretli, birbirini tam <b>götürdü</b>. Kaynak yalnız direnci görüyor, gerilim ile akım aynı anda tepe yapıyor.</p>' : '<p>Reaktans yok, açı 0°.</p>';
      else if (X > 0) m += `<p>X artı, ok <b>yukarı</b> bakıyor. ${vC ? 'Bobinin etkisi kondansatörünkinden büyük. ' : ''}Gerilim akımın ${ac(+t.toFixed(1))} önünde: v(t) tepesi solda, yani daha erken.</p>`;
      else m += `<p>X eksi, ok <b>aşağı</b> bakıyor. ${vL ? 'Kondansatörün etkisi bobininkinden büyük. ' : ''}Akım gerilimin ${ac(+(-t).toFixed(1))} önünde: i(t) tepesi solda, yani daha erken.</p>`;
      const buy = eski && s[son] > eski[son];
      const n = {
        R: `Yalnız R değişti: yatay kenar ${buy ? 'uzadı, açı 0°\'ye yaklaştı' : 'kısaldı, açı ±90°\'ye yaklaştı'}. Düşey kenar aynı kaldı.`,
        L: `Yalnız L değişti: X<sub>L</sub> = ωL ${buy ? 'büyüdü' : 'küçüldü'}. Yatay kenar aynı.`,
        C: `Yalnız C değişti. C paydada olduğu için ${buy ? 'büyüyünce' : 'küçülünce'} 1/(ωC) ${buy ? '<b>küçüldü</b>' : '<b>büyüdü</b>'}. Yatay kenar aynı.`,
        w: `Eleman değerleri aynı, yalnız ω değişti. ${vL ? `X<sub>L</sub> ${buy ? 'büyüdü' : 'küçüldü'}. ` : ''}${vC ? `X<sub>C</sub>'nin büyüklüğü ${buy ? 'küçüldü' : 'büyüdü'}. ` : ''}R'ye dokunmadı.`,
        tur: 'Eleman değişti. Bobin yukarı, kondansatör aşağı çeker.',
      }[son];
      if (n && (son === 'tur' || (eski && eski[son] !== s[son]))) m += not(n);
      if (eski && !!eski.X && !!X && eski.X > 0 !== X > 0 && son !== 'tur' && son) m += not(`İşaret değişti: devre ${X > 0 ? 'kapasitiften endüktife' : 'endüktiften kapasitife'} geçti.`);
      acik.innerHTML = m;
      eski = Object.assign({ X }, s);
    }
    ciz();
  };

  // ---------------------------------------------------------------- 3) seri ve paralel birleştirme
  V.reg.empBirlestir = function (host) {
    const c = D.kart(host, 'İki empedansı seri ya da paralel birleştirme', 'k14');
    const s = { m: 'paralel', a: ['R', 20], b: ['L', 15.08] };
    const secM = D.secim(c, 'Bağlantı', [['seri', 'Seri'], ['paralel', 'Paralel']], 'paralel', (k) => {
      s.m = k;
      ciz();
    });
    const ay = el('div', 'k14-ay');
    c.append(ay);
    const UC = {};
    [['a', 'Birinci eleman'], ['b', 'İkinci eleman']].forEach(([k, ad]) => {
      const q = el('div', 'k14-el');
      ay.append(q);
      const sc = D.secim(q, ad, [['R', 'Direnç'], ['L', 'Bobin'], ['C', 'Kondansatör']], s[k][0], (e) => {
        s[k][0] = e;
        ciz();
      });
      const kd = D.kaydir(q, ad, { min: 5, max: 60, step: 1, val: 20, yaz: (v) => say(v) + ' Ω' }, (v) => {
        // örnek düğmesi 0,01'lik adım açar; elle oynatınca tam sayıya dön
        if (inp.step !== '1') {
          inp.step = '1';
          v = +inp.value;
          kd.set(v);
        }
        s[k][1] = v;
        ciz();
      });
      const inp = kd.el.querySelector('input');
      UC[k] = (e, v) => {
        s[k] = [e, v];
        sc(e);
        inp.step = Number.isInteger(v) ? '1' : '0.01';
        kd.set(v);
      };
    });
    const g = el('div', 'k14-uc');
    const p0 = el('div', 'viz-stage k1-sahne');
    const p1 = el('div', 'viz-stage k1-sahne');
    const p2 = el('div', 'viz-stage k1-sahne');
    g.append(p0, p1, p2);
    const r = el('div', 'viz-row k1-sat');
    const acik = D.canli();
    c.append(g, r, acik);
    const ayar = (m, a, b) => {
      s.m = m;
      secM(m);
      UC.a(...a);
      UC.b(...b);
      ciz();
    };
    D.dugme(r, 'Soru 14.1', () => ayar('paralel', ['R', 20], ['L', 15.08]));
    D.dugme(r, 'İkiz 14.1', () => ayar('paralel', ['R', 30], ['L', 40]));
    D.dugme(r, 'Ek 7', () => ayar('paralel', ['R', 30], ['C', 40]));
    D.dugme(r, 'Bobin ve kondansatör', () => ayar(s.m, ['L', 60], ['C', 20]));
    // Uç uca iki ok ve toplamları. b: birim yazısı
    function duzlem(bas, A, B, T, ad, bir, cT) {
      const nok = [[0, 0], A, B, T].filter(Boolean);
      const mx = Math.max(...nok.map((p) => p[0]), 1e-9);
      const yu = Math.max(...nok.map((p) => p[1]), 0);
      const yd = Math.min(...nok.map((p) => p[1]), 0);
      const o = Math.min(172 / mx, 150 / Math.max(yu - yd, 1e-9));
      const x0 = mx < 1e-8 ? 110 : 40;
      const y0 = 48 + (150 - (yu - yd) * o) / 2 + yu * o;
      const X = (p) => x0 + p[0] * o;
      const Y = (p) => y0 - p[1] * o;
      let q = D.yazi(130, 11, bas, 'dv-ad') + `<path class="ek" d="M14,${S(y0)} H250 M${x0},28 V212"/>`;
      return { q, X, Y, son: (ic) => D.svg(262, 222, q + ic, `${bas}: ${ad}`), cT, bir };
    }
    function ciz() {
      const A = emp2(s.a);
      const B = emp2(s.b);
      const T = birlestir(A, B, s.m);
      const par = s.m === 'paralel';
      const top = topla(A, B);
      // devre
      const cz = ([e], x, y, yat) => {
        const h = e === 'R' ? D.direnc(x, y, { dik: true }) : e === 'L' ? D.bobin(x, y) : D.kondansator(x, y);
        return yat ? `<g transform="rotate(-90 ${x} ${y})">${h}</g>` : h;
      };
      let o;
      if (par) {
        o = D.tel([[44, 40], [230, 40], [230, 180], [44, 180], [44, 40]]) + D.tel([[140, 40], [140, 180]]) + D.dugum(140, 40) + D.dugum(140, 180);
        o += cz(s.a, 140, 110) + cz(s.b, 230, 110) + D.yazi(120, 110, kar(A), 'kal d-r', 'end') + D.yazi(210, 110, kar(B), 'kal d-x', 'end');
      } else {
        o = D.tel([[44, 40], [230, 40], [230, 180], [44, 180], [44, 40]]) + cz(s.a, 100, 40, true) + cz(s.b, 180, 40, true);
        o += D.yazi(100, 72, kar(A), 'kal d-r') + D.yazi(180, 72, kar(B), 'kal d-x');
      }
      o += D.acKaynak(44, 110, { cls: 'dolu' }) + D.yazi(137, 11, par ? 'Paralel bağlı' : 'Seri bağlı', 'dv-ad');
      o += D.yazi(137, 205, 'değerler ohm', 'dv-k');
      p0.innerHTML = D.svg(262, 222, o, `${par ? 'Paralel' : 'Seri'} bağlı ${elAd[s.a[0]]} ve ${elAd[s.b[0]]}`);
      p2.hidden = !par;
      g.classList.toggle('iki', !par);
      const ad3 = (f, a, t, n, cT) =>
        [[[a[0] / 2, a[1] / 2], n[0], 'r', a], [[(a[0] + t[0]) / 2, (a[1] + t[1]) / 2], n[1], 'x', [t[0] - a[0], t[1] - a[1]]], [[t[0] / 2, t[1] / 2], n[2], cT, t]]
          .map(([p, y, k, d], i) => {
            if (ay) return Math.hypot(...d) < 1e-9 ? '' : adK(f, i === 1 ? a : [0, 0], i ? t : a, y, k, i);
            // yazı okun yanına: yatay okta üste ya da alta, dikey okta sağa ya da sola
            const yatay = Math.abs(d[0]) > Math.abs(d[1]) * 2;
            const q = i === 2 ? [-9, t[1] < 0 ? 13 : -9] : yatay ? [0, t[1] < 0 ? -13 : 14] : [i ? 10 : -8, 0];
            return Math.hypot(...d) < 1e-9 ? '' : D.yazi(S(f.X(p) + q[0]), S(f.Y(p) + q[1]), y, 'kal d-' + k, yatay && i < 2 ? 'middle' : i === 1 ? 'start' : 'end');
          })
          .join('');
      // iki ok aynı doğrultudaysa üst üste binmesin diye yan yana çizilir: [birinci, ikinci, sonuç]
      const ay = A[0] * B[1] === A[1] * B[0];
      const g0 = A[0] ? 16 : 20;
      const KY = [0, ay ? g0 : 0, ay ? -g0 : 0];
      const kx = (i) => (A[0] ? 0 : KY[i]);
      const ky = (i) => (A[0] ? KY[i] : 0);
      // yan yana çizimde yazı: yatayda okların ucunda; dikeyde 1. ok ucunda, 2. ok sağda, sonuç solda. b, u: okun başı ve ucu
      const adK = (f, b, u, y, k, i) =>
        A[0]
          ? D.yazi(S(f.X(u) + 6), S(f.Y(u) + ky(i)), y, 'kal d-' + k, 'start')
          : i
            ? D.yazi(S(f.X(u) + kx(i) + (i === 1 ? 9 : -9)), S((f.Y(b) + f.Y(u)) / 2), y, 'kal d-' + k, i === 1 ? 'start' : 'end')
            : D.yazi(S(f.X(u)), S(f.Y(u) + (u[1] > 0 ? -12 : 13)), y, 'kal d-' + k);
      const okc = (f, p, q, i, k, cls) => ucOk(f.X(p) + kx(i), f.Y(p) + ky(i), f.X(q) + kx(i), f.Y(q) + ky(i), k, cls);
      // ok ucuna yazı; yon: iki ok üst üsteyse biri sola, öbürü sağa
      const uAd = (f, p, y, k, yon) => {
        const i = k === 'r' ? 0 : k === 'x' ? 1 : 2;
        if (ay) return adK(f, [0, 0], p, y, k, i);
        const dik = Math.abs(p[0]) < 1e-9;
        return D.yazi(S(f.X(p) + (dik ? (yon < 0 ? -8 : 9) : k === 'z' ? 9 : -4)), S(f.Y(p) + (dik ? (p[1] > 0 ? 8 : -8) : k === 'z' ? 0 : yon < 0 ? -13 : 14)), y, 'kal d-' + k, dik && yon < 0 ? 'end' : dik || k === 'z' ? 'start' : 'middle');
      };
      const uc3 = (f, a, b, t, cT) => okc(f, [0, 0], a, 0, 'r') + okc(f, a, t, 1, 'x') + okc(f, [0, 0], t, 2, cT);
      let m = '';
      if (!par) {
        const f = duzlem('Z okları uç uca', A, top, null, kar(top), 'Ω');
        p1.innerHTML = f.son(uc3(f, A, B, top, 'z') + ad3(f, A, top, ['Z_1', 'Z_2', 'Z_s'], 'z'));
        const [z, t] = kut(top);
        m += satir(`Z<sub>s</sub> = (<b class="r-r">${kar(A)}</b>) + (<b class="r-x">${kar(B)}</b>) = <b class="r-z">${kar(top)} Ω</b>${z > 1e-9 ? ` = ${fz(z, t, 'Ω')}` : ''}`);
        if (z < 1e-9) m += '<p>Oklar zıt yönde ve eşit boyda: toplam <b>sıfır</b>. Kaynak kısa devre görür.</p>';
        else if (s.a[0] === s.b[0]) m += '<p>Aynı türden iki eleman. Oklar aynı yönde olduğu için büyüklükler düz toplanır.</p>';
        else if (s.a[0] !== 'R' && s.b[0] !== 'R') m += `<p>Bobin yukarı, kondansatör aşağı çekiyor. Oklar birbirini <b>götürüyor</b>, toplam (${say(z)} Ω) düz toplamdan (${say(s.a[1] + s.b[1])} Ω) küçük. Uzun olan kazanıyor: devre ${top[1] > 0 ? 'endüktif' : 'kapasitif'}.</p>`;
        else m += `<p>Oklar birbirine dik, bir dik üçgen oluştu. Büyüklük düz toplam (${say(s.a[1] + s.b[1])} Ω) değil, hipotenüs: ${say(z)} Ω.</p>`;
      } else {
        const Ya = ters(A);
        const Yb = ters(B);
        const Yt = topla(Ya, Yb);
        const f = duzlem('1. adım: 1/Z okları', Ya, Yt, null, kar(Yt, 4), 'S');
        p1.innerHTML = f.son(uc3(f, Ya, Yb, Yt, 'y') + ad3(f, Ya, Yt, ['1/Z_1', '1/Z_2', '1/Z_p'], 'y'));
        const h = duzlem('2. adım: tersi, Z', A, B, T, T ? kar(T) : 'sonsuz', 'Ω');
        p2.innerHTML = h.son(okc(h, [0, 0], A, 0, 'r', 'kes') + okc(h, [0, 0], B, 1, 'x', 'kes') + (T ? okc(h, [0, 0], T, 2, 'z') : '') + uAd(h, A, 'Z_1', 'r', -1) + uAd(h, B, 'Z_2', 'x', 1) + (T ? uAd(h, T, 'Z_p', 'z', 0) : ''));
        m += satir(`1/Z<sub>p</sub> = (<b class="r-r">${kar(Ya, 4)}</b>) + (<b class="r-x">${kar(Yb, 4)}</b>) = <b class="r-y">${kar(Yt, 4)} S</b>`);
        if (!T) m += '<p>İki admitans birbirini tam götürdü: 1/Z<sub>p</sub> = 0. Tersi <b>sonsuzdur</b>, kaynaktan bakınca devre açık gibi görünür.</p>';
        else {
          const [z, t] = kut(T);
          const [pz, pt] = kut(top);
          const pay = kut(A)[1] + kut(B)[1];
          m += satir(`Z<sub>p</sub> = <b class="r-z">${fz(z, t, 'Ω')}</b> = ${kar(T)} Ω`);
          m += satir(`Kısa yol: ${fz(s.a[1] * s.b[1], pay)} / (${kar(top)}) = ${fz(s.a[1] * s.b[1], pay)} / ${fz(pz, pt)}`);
          const kck = s.a[1] <= s.b[1] ? s.a : s.b;
          if (s.a[0] === s.b[0]) m += `<p>Aynı türden iki eleman. Paralelde sonuç ikisinden de küçük: ${say(z)} Ω.</p>`;
          else if (s.a[0] !== 'R' && s.b[0] !== 'R') m += `<p>1/Z okları zıt yönde, birbirini götürüyor. Toplam küçülünce <b>tersi büyüyor</b>: ${say(z)} Ω, küçük olandan (${say(kck[1])} Ω) büyük. Ohm'u küçük olan ${elAd[kck[0]]} baskın.</p>`;
          else if (s.a[1] === s.b[1]) m += `<p>İki kolun ohm'u eşit, akım büyüklükleri de eşit. Açı tam ortada: ${ac(t)}.</p>`;
          else m += `<p>Kesikli oklar kolların kendi empedansları. Akımın çoğu ohm'u küçük olan <b>${elAd[kck[0]]}</b> kolundan geçer, bu yüzden sonuç oku ona yakındır. Büyüklük (${say(z)} Ω) iki koldan da küçük.</p>`;
        }
      }
      acik.innerHTML = m;
    }
    const emp2 = ([e, v]) => (e === 'R' ? [v, 0] : e === 'L' ? [0, v] : [0, -v]);
    ayar('paralel', ['R', 20], ['L', 15.08]);
  };

  // ---------------------------------------------------------------- 4) kutu antrenmanı
  V.reg.empKutu = function (host) {
    const c = D.kart(host, 'Dalgalardan elemanı bulma antrenmanı', 'k14');
    const ust = el('div', 'k1-bas', '<b>Kutuda ne var?</b><span class="k1-puan" aria-live="polite"></span>');
    const puan = ust.querySelector('.k1-puan');
    const soru = el('p', 'k14-soru');
    const g = el('div', 'k14-iki');
    const p1 = el('div', 'viz-stage k1-sahne');
    const p2 = el('div', 'viz-stage k1-sahne');
    g.append(p1, p2);
    const sik = el('div', 'k14-sik');
    const acik = D.canli();
    const r = el('div', 'viz-row k1-sat');
    c.append(ust, soru, g, sik, r, acik);
    let q;
    let dogru = 0;
    let top = 0;
    const ipucu = D.dugme(r, 'Açı farkını göster', () => {
      const fv = norm(q.tv - (q.sin ? 90 : 0));
      acik.innerHTML = (q.sin ? satir(`v sinüsle verilmiş, önce kosinüse çevir: ${ac(q.tv)} − 90° = ${ac(q.tv - 90)}${fv !== +(q.tv - 90).toFixed(2) ? ', bu da ' + ac(fv) + ' demektir' : ''}`) : '') + satir(`θ<sub>z</sub> = θ<sub>v</sub> − θ<sub>i</sub> = ${ac(q.tz)}`) + '<p>Artı ise bobin, eksi ise kondansatör var. Tam ±90° ise direnç yok, 0° ise yalnız direnç var.</p>';
    });
    const sonraki = D.dugme(r, 'Sıradaki', yeni, 'primary');
    const zmn = (a, f, t) => `${say(a)} ${f}(${q.w}t${t ? isr(t) + '°' : ''})`;
    function yeni() {
      const odak = document.activeElement === sonraki;
      q = kutuUret(Math.random);
      soru.innerHTML = `v(t) = <b class="r-v">${zmn(q.vm, q.sin ? 'sin' : 'cos', q.tv)} V</b><br>i(t) = <b class="r-i">${zmn(q.im, 'cos', q.ti)} A</b>`;
      let o = D.tel([[50, 30], [250, 30], [250, 150], [50, 150], [50, 30]]) + D.acKaynak(50, 90, { cls: 'dolu' }) + D.yazi(76, 90, 'v(t)', 'kal d-v', 'start');
      o += D.ok(150, 30, 'sag') + D.yazi(150, 12, 'i(t)', 'kal d-i') + `<g class="dv-el dolu"><rect x="222" y="60" width="56" height="60" rx="5"/></g>` + D.yazi(250, 90, '?', 'k14-soruis');
      p1.innerHTML = D.svg(310, 168, o, 'Kaynak ve içi bilinmeyen kutu');
      p2.innerHTML = dalga(norm(q.tv - (q.sin ? 90 : 0)), q.ti, 'Kutunun gerilim ve akım dalgaları');
      acik.innerHTML = `<p>${q.tur.length === 2 ? 'Kutuda <b>seri</b> bağlı iki eleman var.' : 'Kutuda <b>tek</b> eleman var.'} Açı farkının işaretine bak, sonra Z = V/I hesapla.</p>`;
      ipucu.disabled = false;
      sonraki.disabled = true;
      sik.innerHTML = '';
      q.sik.forEach((s) => {
        const b = D.dugme(sik, s.y, () => cevap(s, b));
        b.sonuc = s;
      });
      if (odak) sik.querySelector('button').focus();
    }
    function cevap(s, b) {
      top++;
      if (s.d) dogru++;
      const odak = sik.contains(document.activeElement);
      sik.querySelectorAll('button').forEach((x) => {
        x.disabled = true;
        if (x.sonuc.d) x.classList.add('dgr');
      });
      if (!s.d) b.classList.add('yns');
      ipucu.disabled = true;
      sonraki.disabled = false;
      const fv = norm(q.tv - (q.sin ? 90 : 0));
      let m = `<p class="k1-hukum ${s.d ? 'ak' : 'pa'}">${s.d ? 'Doğru' : 'Yanlış'}</p>`;
      if (!s.d) m += not('Seçtiğin şık nereden geliyor? ' + s.n);
      if (q.sin) m += satir(`Sinüs → kosinüs: ${ac(q.tv)} − 90° = ${ac(q.tv - 90)}${fv !== +(q.tv - 90).toFixed(2) ? ' = ' + ac(fv) : ''}`);
      m += satir(`Z = ${fz(q.vm, fv)} / ${fz(q.im, q.ti)} = <b>${fz(q.z, q.tz, 'Ω')}</b> = ${kar([q.R, q.X])} Ω`);
      if (q.X > 0) m += satir(`X = ${say(q.X)} &gt; 0: bobin. L = X/ω = ${say(q.X)}/${q.w} = <b>${mH(q.L)}</b>`);
      if (q.X < 0) m += satir(`X = ${say(q.X)} &lt; 0: kondansatör. C = 1/(ω|X|) = 1/(${q.w} · ${say(-q.X)}) = <b>${uF(q.C)}</b>`);
      m += satir(q.R ? `Direnç: gerçek kısım, <b>${say(q.R)} Ω</b>` : 'Gerçek kısım 0: direnç yok.');
      acik.innerHTML = m;
      puan.textContent = `Doğru: ${dogru} / ${top}`;
      if (odak) sonraki.focus();
    }
    yeni();
  };
})();

/* Konu 15 arayüzleri: rlcFazor, spAdim, ucYontem, acSik */
(function () {
  'use strict';
  const V = window.BZV;
  const D = V.D;
  const el = V.el;
  const say = D.say;
  const RD = Math.PI / 180;

  // ---------------------------------------------------------------- karmaşık hesap: [gerçek, sanal]
  const top = (...z) => z.reduce((p, q) => [p[0] + q[0], p[1] + q[1]], [0, 0]);
  const eks = (p) => [-p[0], -p[1]];
  const car = (p, q) => [p[0] * q[0] - p[1] * q[1], p[0] * q[1] + p[1] * q[0]];
  const bol = (p, q) => {
    const m = q[0] * q[0] + q[1] * q[1];
    return [(p[0] * q[0] + p[1] * q[1]) / m, (p[1] * q[0] - p[0] * q[1]) / m];
  };
  const P = (r, a) => [r * Math.cos(a * RD), r * Math.sin(a * RD)];
  const boy = (z) => Math.hypot(z[0], z[1]);
  const aci = (z) => (boy(z) < 1e-9 ? 0 : Math.atan2(Math.abs(z[1]) < 1e-9 ? 0 : z[1], z[0]) / RD);
  const norm = (a) => {
    a = ((a % 360) + 360) % 360;
    return a > 180 + 1e-9 ? a - 360 : a;
  };
  const kes = (x) => (Math.abs(x) < 5e-10 ? 0 : x);
  // 2,92∠−30,96°
  const fz = (z, b) => `${say(kes(boy(z)))}∠${say(kes(aci(z)))}°${b ? ' ' + b : ''}`;
  // 2,5 − j1,5   ·  −j4  ·  8
  const dik = (z, o) => {
    const n = o == null ? 2 : o;
    const sf = (x) => Math.abs(x) < 0.5 * Math.pow(10, -n);
    if (sf(z[1])) return sf(z[0]) ? '0' : say(z[0], n);
    const j = Math.abs(Math.abs(z[1]) - 1) < 1e-9 ? 'j' : 'j' + say(Math.abs(z[1]), n);
    if (sf(z[0])) return (z[1] < 0 ? '−' : '') + j;
    return `${say(z[0], n)}${z[1] < 0 ? ' − ' : ' + '}${j}`;
  };

  // Seri RLC: V fazörü, R ohm, L henry, C farad, f hertz
  function rlc(Vs, R, L, C, f) {
    const w = 2 * Math.PI * f;
    const XL = w * L;
    const XC = -1 / (w * C);
    const Z = [R, XL + XC];
    const I = bol(Vs, Z);
    return { w, XL, XC, Z, I, R: car([R, 0], I), L: car([0, XL], I), C: car([0, XC], I) };
  }
  // Seri-paralel ağ: a girişte, b ortada, c ve d sağ kolda
  function ag(q) {
    const Zs = top(q.c, q.d);
    const Zp = bol(car(q.b, Zs), top(q.b, Zs));
    const Zq = top(q.a, Zp);
    const I1 = bol(q.Vs, Zq);
    const Va = car(q.a, I1);
    const V1 = top(q.Vs, eks(Va));
    const I2 = bol(V1, q.b);
    const I3 = bol(V1, Zs);
    return { Zs, Zp, Zq, I1, Va, V1, I2, I3, Vc: car(q.c, I3), Vd: car(q.d, I3) };
  }
  // Üç yöntem. yer: 1 → sol kol 1+j, −1 → sol kol 1−j. E = V2 − V1. Is yukarı artı.
  function uc(yer, E, Is) {
    const Za = [1, yer];
    const Zb = [1, -yer];
    const sag = top([Is, 0], bol([E, 0], Za)); // 2·V2
    const V2 = bol(sag, [2, 0]);
    const b1 = top([E, 0], car(Za, [Is, 0]));
    const D3 = eks(car(Zb, b1));
    const I3 = bol(D3, [4, 0]);
    return { Za, Zb, sag, V2, V1: top(V2, [-E, 0]), b1, D3, I3, dugum: V2, cevre: eks(I3), s1: [Is / 2, 0], s2: bol(car([E, 0], Zb), [4, 0]) };
  }

  // Şık üretici. r: 0-1 arası rastgele sayı veren işlev
  function sikUret(r) {
    const sec = (l) => l[Math.floor(r() * l.length)];
    for (;;) {
      const tur = sec(['seri', 'seri', 'bolge', 'kcl']);
      const q = { tur };
      let dogru;
      let yan;
      if (tur === 'seri') {
        const [a, b, h] = sec([[3, 4, 5], [4, 3, 5], [6, 8, 10], [8, 6, 10], [5, 12, 13], [12, 5, 13], [12, 16, 20], [9, 12, 15]]);
        const isr = sec([1, -1]);
        const k = sec([2, 3, 5, 7, 9, 11]);
        q.R = a;
        q.XL = isr > 0 ? b + k : k;
        q.XC = isr > 0 ? -k : -(b + k);
        q.Vm = h * sec([2, 3, 4, 5]);
        q.tv = sec([-40, -20, 0, 10, 20, 30, 45, 60]);
        const Vs = P(q.Vm, q.tv);
        const Z = [q.R, q.XL + q.XC];
        const tz = aci(Z);
        q.Z = Z;
        dogru = bol(Vs, Z);
        yan = [
          [bol(Vs, [q.R, q.XL - q.XC]), `Kondansatörün eksisini unuttun: Z = ${dik([q.R, q.XL - q.XC])} Ω aldın.`],
          [P(boy(dogru), q.tv + tz), 'Bölmede açıları <b>topladın</b>. Bölmede paydanın açısı çıkarılır.'],
          [P(q.Vm / (q.R + Math.abs(Z[1])), q.tv - tz), `|Z|'yi düz topladın: ${q.R} + ${say(Math.abs(Z[1]))}. Doğrusu √(${q.R}² + ${say(Math.abs(Z[1]))}²) = ${say(h)}.`],
          [P(boy(dogru), tz - q.tv), 'Çıkarmayı ters sırada yaptın. Gerilimin açısından empedansın açısı çıkarılır.'],
        ];
      } else if (tur === 'bolge') {
        const [a, b] = sec([[3, 4], [4, 3], [1, 2], [2, 1], [1, 1], [2, 3], [5, 2], [1, 3]]);
        const sb = sec([1, -1]);
        q.z = [-a, sb * b];
        dogru = q.z;
        yan = [
          [eks(q.z), 'tan⁻¹ tuşunun verdiği açıyı düzeltmeden aldın. Gerçek kısım <b>eksi</b>, ok sol yarıda. 180° eklemen ya da çıkarman gerekir.'],
          [[-a, -sb * b], 'Sanal kısmın işaretini ters aldın. Ok yatay eksenin öbür tarafına geçti.'],
          [P(a + b, aci(q.z)), `Büyüklüğü düz topladın: ${a} + ${b}. Doğrusu √(${a}² + ${b}²).`],
        ];
      } else {
        const A = [sec([2, 3, 4]), sec([30, 45, 60])];
        const B = [sec([2, 3, 4, 5]), sec([-60, -45, -30, 0])];
        q.A = A;
        q.B = B;
        const z1 = P(...A);
        const z2 = P(...B);
        dogru = top(z1, eks(z2));
        if (Math.abs(dogru[0]) < 0.05) continue;
        yan = [
          [top(z1, z2), 'Akımları topladın. KCL: I_1 = I_2 + I_3, öyleyse I_3 = I_1 − I_2.'],
          [P(Math.abs(A[0] - B[0]), A[1] - B[1]), 'Büyüklükleri ve açıları ayrı ayrı çıkardın. Çıkarma yalnız a + jb biçiminde yapılır.'],
          dogru[0] < 0
            ? [eks(dogru), 'Gerçek kısım eksi çıkıyor. tan⁻¹ sonucuna 180° düzeltmesi yapmadın.']
            : [eks(dogru), 'I_2 − I_1 hesapladın. Büyüklük aynı, yön tam ters.'],
        ];
      }
      const s = [{ z: dogru, d: true }, ...yan.map(([z, n]) => ({ z, n, d: false }))];
      s.forEach((x) => (x.y = fz(x.z)));
      if (s.some((x) => boy(x.z) < 0.05) || new Set(s.map((x) => x.y)).size < s.length) continue;
      // yanlışlardan üçü, sonra karıştır
      const sec3 = s.slice(1);
      while (sec3.length > 3) sec3.splice(Math.floor(r() * sec3.length), 1);
      const l = [s[0], ...sec3];
      for (let i = l.length - 1; i > 0; i--) {
        const k = Math.floor(r() * (i + 1));
        [l[i], l[k]] = [l[k], l[i]];
      }
      q.sik = l;
      return q;
    }
  }
  V.konu15 = { rlc, ag, uc, sikUret, fz, dik };

  // ---------------------------------------------------------------- çizim
  const S = (n) => (+n).toFixed(1);
  function ok(x1, y1, x2, y2, c, cls) {
    const L = Math.hypot(x2 - x1, y2 - y1);
    if (L < 2) return `<circle class="d-${c}" cx="${S(x1)}" cy="${S(y1)}" r="3"/>`;
    const a = Math.atan2(y2 - y1, x2 - x1);
    const b = Math.min(11, L * 0.6);
    return (
      `<path class="okc s-${c} ${cls || ''}" d="M${S(x1)},${S(y1)} L${S(x2 - Math.cos(a) * b * 0.8)},${S(y2 - Math.sin(a) * b * 0.8)}"/>` +
      `<path class="d-${c}" d="M0,0 L${S(-b)},${S(b * 0.45)} L${S(-b)},${S(-b * 0.45)} Z" transform="translate(${S(x2)},${S(y2)}) rotate(${S(a / RD)})"/>`
    );
  }
  // Fazör düzlemi. oklar: {z, b (başlangıç), c, ad, cls, yan (etiket ortada, dik kaydırma pikseli)}
  function duzlem(o) {
    const { w, h, x0, y0, k } = o;
    let s = `<path class="ek" d="M6,${y0} H${w - 6} M${x0},6 V${h - 6}"/>`;
    s += D.yazi(w - 6, y0 + 12, 'gerçek', 'dv-k', 'end') + D.yazi(x0 - 12, 12, 'j', 'dv-k', 'end');
    let e = '';
    o.oklar.forEach((q) => {
      const b = q.b || [0, 0];
      const [x1, y1, x2, y2] = [x0 + b[0] * k, y0 - b[1] * k, x0 + (b[0] + q.z[0]) * k, y0 - (b[1] + q.z[1]) * k];
      s += ok(x1, y1, x2, y2, q.c, q.cls);
      const L = Math.hypot(x2 - x1, y2 - y1);
      if (!q.ad || L < 5) return;
      const [ux, uy] = [(x2 - x1) / L, (y2 - y1) / L];
      let yan = q.yan;
      if (o.dis) {
        // etiket üçgenin dışında kalsın: ağırlık merkezinden uzak taraf
        const [mx, my] = [(x1 + x2) / 2 - (x0 + o.dis[0] * k), (y1 + y2) / 2 - (y0 - o.dis[1] * k)];
        yan = -uy * mx + ux * my >= 0 ? 14 : -14;
      }
      const [ex, ey] = yan ? [(x1 + x2) / 2 - uy * yan, (y1 + y2) / 2 + ux * yan] : [x2 + ux * 13 - uy * (q.kay || 0), y2 + uy * 12 + ux * (q.kay || 0)];
      e += D.yazi(S(Math.max(12, Math.min(w - 14, ex))), S(Math.max(10, Math.min(h - 10, ey))), q.ad, 'kal d-' + q.c);
    });
    return D.svg(w, h, s + e, o.etk);
  }
  const yatik = (x, y, h) => `<g transform="rotate(-90 ${x} ${y})">${h}</g>`;
  // Tek eleman. e: R | L | C, d: dikey mi
  const elm = (e, x, y, d) => {
    if (e === 'R') return D.direnc(x, y, { dik: d });
    const h = e === 'L' ? D.bobin(x, y) : D.kondansator(x, y);
    return d ? h : yatik(x, y, h);
  };
  const satir = (t) => `<p class="k1-h">${t}</p>`;
  const not = (t) => `<p class="k1-not">${t}</p>`;

  // ---------------------------------------------------------------- 1) seri RLC: fazör diyagramı ve frekans
  V.reg.rlcFazor = function (host) {
    const c = D.kart(host, 'Seri RLC devresinde fazör diyagramı ve frekans', 'k15');
    const Vs = P(50, 30);
    const L = 0.02;
    const C = 50e-6;
    const F0 = 1 / (2 * Math.PI * Math.sqrt(L * C));
    const s = { f: 60, R: 25, sira: 'RLC', gor: 'bas' };
    let son = '';
    const ust = el('div', 'k15-ust');
    c.append(ust);
    D.secim(ust, 'Eleman sırası', [['RLC', 'R–L–C'], ['CRL', 'C–R–L'], ['LCR', 'L–C–R']], 'RLC', (k) => {
      s.sira = k;
      son = 'sira';
      ciz();
    });
    D.secim(ust, 'Okların çizimi', [['bas', 'Başlangıçtan'], ['uc', 'Uç uca']], 'bas', (k) => {
      s.gor = k;
      son = 'gor';
      ciz();
    });
    const g = el('div', 'k15-iki');
    const sol = el('div', 'k15-sutun');
    const dv = el('div', 'viz-stage k1-sahne');
    const eg = el('div', 'viz-stage k1-sahne');
    const dz = el('div', 'viz-stage k1-sahne');
    sol.append(dv, eg);
    g.append(sol, dz);
    const kay = el('div', 'k1-kaylar');
    const r = el('div', 'viz-row k1-sat');
    const acik = D.canli();
    c.append(g, kay, r, acik);
    const kf = D.kaydir(kay, 'Frekans f', { min: 20, max: 400, val: 60, yaz: () => say(s.f, 1) + ' Hz' }, (v) => {
      s.f = v;
      kf.set(v);
      son = 'f';
      ciz();
    });
    const kr = D.kaydir(kay, 'Direnç R', { min: 15, max: 60, step: 5, val: 25, yaz: (v) => v + ' Ω' }, (v) => {
      s.R = v;
      son = 'R';
      ciz();
    });
    const git = (f, R) => {
      s.f = f;
      s.R = R || s.R;
      kf.set(f);
      kr.set(s.R);
      son = 'f';
      ciz();
    };
    D.dugme(r, 'Soru 15.1 (60 Hz)', () => git(60, 25));
    D.dugme(r, 'Rezonansa git', () => git(F0), 'primary-soft');
    D.dugme(r, 'Yüksek frekans (300 Hz)', () => git(300));
    function ciz() {
      const q = rlc(Vs, s.R, L, C, s.f);
      const RZ = Math.abs(q.Z[1]) < 0.15;
      const dgr = { R: s.R + ' Ω', L: 'j' + say(q.XL, 1) + ' Ω', C: '−j' + say(-q.XC, 1) + ' Ω' };
      const ren = { R: 'r', L: 'l', C: 'c' };
      // devre
      let o = D.tel([[44, 46], [330, 46], [330, 150], [44, 150], [44, 46]]) + D.acKaynak(44, 98, { cls: 'dolu' });
      [...s.sira].forEach((e, n) => {
        const x = 116 + n * 82;
        o += elm(e, x, 46) + D.yazi(x, 18, `V_${e} = ${say(boy(q[e]), 1)} V`, 'kal kc d-' + ren[e]) + D.yazi(x, 76, dgr[e], 'dv-k');
      });
      o += D.yazi(72, 98, '50∠30° V', 'dv-k', 'start') + D.ok(200, 150, 'sol') + D.yazi(200, 130, `I = ${say(boy(q.I))} A`, 'kal d-i');
      dv.innerHTML = D.svg(350, 168, o, `Seri devre, sıra ${s.sira}, frekans ${say(s.f, 1)} Hz`);
      // akım-frekans eğrisi
      const X = (f) => 36 + ((f - 20) * 290) / 380;
      const Yy = (i) => 128 - i * 30;
      let p = '';
      for (let f = 20; f <= 400; f += 2) p += (f > 20 ? 'L' : 'M') + S(X(f)) + ',' + S(Yy(boy(rlc(Vs, s.R, L, C, f).I)));
      let u = `<path class="ek" d="M36,12 V128 H334"/><path class="ims" d="M${S(X(F0))},14 V128"/><path class="egr" d="${p}"/>`;
      u += D.yazi(S(X(F0) + 5), 14, `f_0 = ${say(F0, 1)} Hz`, 'dv-k', 'start') + D.yazi(30, 14, 'I', 'dv-k', 'end') + [1, 2, 3].map((i) => D.yazi(30, Yy(i), String(i), 'dv-k', 'end')).join('');
      u += [100, 200, 300, 400].map((f) => D.yazi(S(X(f)), 141, String(f), 'dv-k')).join('') + D.yazi(S(X(50)), 141, 'Hz', 'dv-k');
      u += `<circle class="nokta" cx="${S(X(s.f))}" cy="${S(Yy(boy(q.I)))}" r="6"/>`;
      eg.innerHTML = D.svg(350, 152, u, `Akımın büyüklüğü, ${say(s.f, 1)} Hz için ${say(boy(q.I))} A`);
      // fazör düzlemi
      const ok1 = [];
      if (s.gor === 'bas') [...'RLC'].forEach((e) => ok1.push({ z: q[e], c: ren[e], ad: 'V_' + e, kay: e === 'R' ? -17 : 0 }));
      else {
        let b = [0, 0];
        const kay2 = { R: 0, L: 1, C: -1 };
        // L ile C aynı doğru üzerinde: görülsün diye birkaç piksel yana kaydırılır
        const n = P(1, aci(q.R));
        [...s.sira].forEach((e) => {
          const d = [n[0] * kay2[e] * 2.2, n[1] * kay2[e] * 2.2];
          ok1.push({ z: q[e], b: top(b, d), c: ren[e], ad: 'V_' + e, yan: 13 });
          b = top(b, q[e]);
        });
      }
      if (s.gor === 'bas') ok1.push({ z: Vs, c: 'v', ad: 'V' });
      else ok1.unshift({ z: Vs, c: 'v', ad: 'V', cls: 'gen' });
      const yon = P(1, aci(q.I));
      ok1.unshift({ z: [yon[0] * 82, yon[1] * 82], c: 'i', ad: 'I', cls: 'kes', kay: 9 });
      dz.innerHTML = duzlem({ w: 330, h: 330, x0: 150, y0: 165, k: 1.62, oklar: ok1, etk: `Fazör diyagramı: akımın açısı ${say(aci(q.I), 1)} derece, gerilimin açısı 30 derece` });
      // açıklama
      const fark = norm(aci(q.I) - 30);
      const hal = RZ ? 'REZONANS' : q.Z[1] > 0 ? 'ENDÜKTİF' : 'KAPASİTİF';
      let m = `<p class="k15-huk"><b>${hal}</b> <span>Z = ${dik(q.Z)} Ω = ${fz(q.Z)} Ω</span> <span>I = ${fz(q.I)} A</span></p>`;
      if (RZ) m += `<p>X<sub>L</sub> = ${say(q.XL, 1)} ile X<sub>C</sub> = ${say(q.XC, 1)} birbirini götürdü. V<sub>L</sub> ile V<sub>C</sub> eşit boyda ve zıt. Kaynak yalnız direnci görüyor: akım en büyük (50/${s.R} = ${say(50 / s.R)} A) ve gerilimle <b>aynı yönde</b>.</p>`;
      else if (q.Z[1] < 0) m += `<p>|X<sub>C</sub>| = ${say(-q.XC, 1)}, X<sub>L</sub> = ${say(q.XL, 1)}: kondansatör ağır basıyor. V<sub>C</sub> oku V<sub>L</sub>'den uzun. Akım gerilimin <b>${say(Math.abs(fark), 1)}° önünde</b>.</p>`;
      else m += `<p>X<sub>L</sub> = ${say(q.XL, 1)}, |X<sub>C</sub>| = ${say(-q.XC, 1)}: bobin ağır basıyor. V<sub>L</sub> oku V<sub>C</sub>'den uzun. Akım gerilimin <b>${say(Math.abs(fark), 1)}° gerisinde</b>.</p>`;
      m += {
        sira: not('Yalnız sırayı değiştirdin. Z, I ve eleman gerilimleri <b>hiç değişmedi</b>: toplamada sıra önemsizdir.' + (s.gor === 'uc' ? ' Oklar başka yoldan gidiyor ama aynı V noktasına varıyor.' : ' “Uç uca” görünümünde yolun nasıl değiştiğine bak.')),
        gor: not(s.gor === 'uc' ? 'Üç gerilim uç uca eklenince V okunun ucuna varıyor. Bu, KVL\'nin çizimidir. V<sub>L</sub> ile V<sub>C</sub> görünsün diye biraz yana kaydırıldı.' : 'Hepsi başlangıçtan çıkınca açılar karşılaştırılır: V<sub>R</sub> akımla aynı yönde, V<sub>L</sub> 90° önde, V<sub>C</sub> 90° geride.'),
        R: not('Direnç, X\'i ve rezonans frekansını değiştirmez. R küçüldükçe eğrinin tepesi yükselir ve sivrilir.'),
        f: not('Frekans yükselince X<sub>L</sub> büyür, |X<sub>C</sub>| küçülür. Bu yüzden devre alçak frekansta kapasitif, yüksek frekansta endüktiftir.'),
      }[son] || not(`V<sub>C</sub> = ${say(boy(q.C), 1)} V, kaynağın 50 V'undan büyük olabilir. V<sub>L</sub> ters yöne baktığı için fazlalığı götürür.`);
      acik.innerHTML = m;
    }
    ciz();
  };

  // ---------------------------------------------------------------- 2) seri-paralel ağ, adım adım
  const AG = {
    ana: { ad: 'Soru 15.2', Vs: P(24, 60), vs: '24∠60° V', a: [4, 0], b: [0, 6], c: [8, 0], d: [0, -4], tip: { a: 'R', b: 'L', c: 'R', d: 'C' } },
    ikiz: { ad: 'İkiz 15.2', Vs: P(20, 30), vs: '20∠30° V', a: [0, 4], b: [0, -8], c: [6, 0], d: [0, 8], tip: { a: 'L', b: 'C', c: 'R', d: 'L' } },
  };
  function agCiz(q, z, f) {
    const v = (k) => (f.vur || []).includes(k);
    const hale = (x, y, d) => `<rect class="dv-hale" x="${x - (d ? 24 : 34)}" y="${y - (d ? 34 : 24)}" width="${d ? 48 : 68}" height="${d ? 68 : 48}" rx="10"/>`;
    const om = (k) => dik(q[k]) + ' Ω';
    let o = '';
    const t = f.sahne;
    const son = t === 'tam' || t === 'zs';
    if (v('a')) o += hale(124, 46);
    if (v('b')) o += hale(196, 116, 1);
    if (v('c')) o += hale(286, 46);
    if (v('d')) o += hale(372, 116, 1);
    if (v('zs')) o += hale(372, 116, 1);
    if (v('zp') || v('zq')) o += hale(196, 116, 1);
    o += D.tel([[44, 46], [son ? 372 : 196, 46]]) + D.tel([[44, 186], [son ? 372 : 196, 186]]) + D.tel([[44, 46], [44, 186]]) + D.tel([[196, 46], [196, 186]]);
    if (son) o += D.tel([[372, 46], [372, 186]]) + D.dugum(196, 46) + D.dugum(196, 186);
    o += D.acKaynak(44, 116, { cls: 'dolu' }) + D.yazi(70, 116, q.vs, 'dv-k', 'start');
    if (t !== 'zeq') o += elm(q.tip.a, 124, 46) + D.yazi(124, 76, om('a'), 'dv-k');
    if (son) o += elm(q.tip.b, 196, 116, true) + D.yazi(218, 116, om('b'), 'dv-k', 'start');
    if (t === 'tam') o += elm(q.tip.c, 286, 46) + D.yazi(286, 76, om('c'), 'dv-k') + elm(q.tip.d, 372, 116, true) + D.yazi(350, 116, om('d'), 'dv-k', 'end');
    if (t === 'zs') o += D.kutu(372, 116, 'Z_s', { dik: true, cls: 'dolu' }) + D.yazi(350, 116, dik(z.Zs) + ' Ω', 'dv-k', 'end');
    if (t === 'zp') o += D.kutu(196, 116, 'Z_p', { dik: true, cls: 'dolu' }) + D.yazi(220, 116, dik(z.Zp) + ' Ω', 'dv-k', 'start');
    if (t === 'zeq') o += D.kutu(196, 116, 'Z_eq', { dik: true, cls: 'dolu' }) + D.yazi(220, 116, dik(z.Zq) + ' Ω', 'dv-k', 'start');
    if (t !== 'zeq') o += D.yazi(196, 22, 'V_1', 'dv-ad ' + (v('V1') ? 'd-c' : ''));
    if (t === 'tam') o += D.yazi(372, 22, 'V_2', 'dv-ad');
    o += D.ok(76, 46, 'sag') + D.yazi(76, 24, 'I_1', 'dv-akim');
    if (son) o += D.ok(196, 74, 'asagi') + D.yazi(210, 72, 'I_2', 'dv-akim', 'start') + D.ok(238, 46, 'sag') + D.yazi(238, 24, 'I_3', 'dv-akim');
    return D.svg(430, 206, o, `${q.ad} devresi, ${{ tam: 'özgün hâli', zs: 'sağ kol tek empedans', zp: 'paralel blok tek empedans', zeq: 'tek eşdeğer empedans' }[t]}`);
  }
  function agKare(q) {
    const z = ag(q);
    const pay = car(q.b, z.Zs);
    const payda = top(q.b, z.Zs);
    const ik = q === AG.ikiz;
    const p = (x) => (x[0] && x[1] ? `(${dik(x)})` : dik(x));
    const k = [];
    const e = (sahne, vur, bul, msg, ek) => k.push(Object.assign({ sahne, vur, bul, msg: D.html(msg).replace(/&lt;(\/?b)&gt;/g, '<$1>') }, ek));
    e('tam', [], [], `Kaynak fazör, elemanlar empedans: çeviri adımı hazır. Kaynağa en uzak uçtan, <b>sağdan</b> daraltmaya başlıyoruz.`);
    e('tam', ['c', 'd'], ['Zs'], `${dik(q.c)} Ω ile ${dik(q.d)} Ω aynı I_3 akımını taşıyor: <b>seri</b>. Topla: Z_s = ${dik(z.Zs)} Ω.`);
    e('zs', ['b', 'zs'], ['Zs'], `Sağ kol tek kutu oldu. ${dik(q.b)} Ω ile Z_s aynı iki nokta arasında: <b>paralel</b>.`);
    e('zs', ['b', 'zs'], ['Zs', 'Zp'], `Çarpım bölü toplam: Z_p = ${p(q.b)} · ${p(z.Zs)} / (${dik(payda)}) = (${dik(pay)}) / (${dik(payda)}) = ${dik(z.Zp)} Ω.${ik ? ' Paydada −j8 ile +j8 birbirini <b>götürdü</b>.' : ''}`);
    e('zp', ['a', 'zp'], ['Zs', 'Zp', 'Zq'], `Giriş elemanı ile Z_p <b>seri</b>: Z_eq = ${dik(q.a)} + ${p(z.Zp)} = ${dik(z.Zq)} Ω.`);
    e('zeq', ['zq'], ['Zs', 'Zp', 'Zq', 'I1'], `Ohm kanunu: I_1 = ${q.vs.replace(' V', '')} ÷ ${fz(z.Zq)} = <b>${fz(z.I1)} A</b>. Büyüklükleri böldük, açıları çıkardık.`);
    const b = ['Zs', 'Zp', 'Zq', 'I1', 'Va', 'V1'];
    e('zp', ['a', 'V1'], b, `Şimdi <b>geri aç</b>. Giriş elemanının gerilimi V_g = ${p(q.a)}·I_1 = ${fz(z.Va)} V. KVL: V_1 = V_s − V_g = <b>${fz(z.V1)} V</b>. Çıkarmayı a + jb biçiminde yaptık.`);
    e('zs', ['b', 'V1'], [...b, 'I2'], `Orta kolun gerilimi V_1: I_2 = V_1 ÷ (${dik(q.b)}) = <b>${fz(z.I2)} A</b>.${z.I2[0] < 0 ? ' Gerçek kısmı eksi, açı 90°\'den büyük.' : ''}`);
    e('zs', ['zs', 'V1'], [...b, 'I2', 'I3'], `Sağ kolun gerilimi de V_1: I_3 = V_1 ÷ (${dik(z.Zs)}) = <b>${fz(z.I3)} A</b>.${z.I3[0] < 0 ? ' Gerçek kısmı eksi, açı 90°\'den büyük.' : ''}`);
    const t = [...b, 'I2', 'I3', 'Vc', 'Vd'];
    e('tam', ['c', 'd'], t, `Sağ kolu aç. I_3 iki elemandan da geçiyor: ${dik(q.c)} Ω üstünde ${fz(z.Vc)} V, ${dik(q.d)} Ω üstünde ${fz(z.Vd)} V.`);
    e('tam', [], t, `<b>KCL sağlaması:</b> I_2'nin ucuna I_3'ü ekle. I_1'in ucuna varıyor. ${dik(z.I2)} artı ${dik(z.I3)}, ${dik(z.I1)} eder.`, { kcl: true });
    e('tam', [], t, `<b>KVL sağlaması:</b> V_g'nin ucuna V_1'i ekle. V_s'nin ucuna varıyor. Devre çözüldü.`, { kcl: true, kvl: true });
    return k;
  }
  V.konu15.agKare = () => Object.keys(AG).map((k) => [k, agKare(AG[k]), ag(AG[k])]);
  V.reg.spAdim = function (host) {
    let q = AG.ana;
    const O = new V.Player(host, {
      speed: 3,
      stageClass: 'k15-sp',
      views: Object.entries(AG).map(([k, x]) => [k, x.ad]),
      render: (f, sure, PL) => {
        const z = ag(q);
        const var_ = (k) => f.bul.includes(k);
        const once = PL.frames[PL.i - 1];
        const yeni = (k) => var_(k) && once && !once.bul.includes(k);
        const ga = 'V_g';
        const oI = [];
        const oV = [];
        if (f.kcl) oI.push({ z: z.I2, c: 'l', ad: 'I_2' }, { z: z.I3, b: z.I2, c: 'c', ad: 'I_3' }, { z: z.I1, c: 'v', ad: 'I_1' });
        else [['I1', 'v', 'I_1'], ['I2', 'l', 'I_2'], ['I3', 'c', 'I_3']].forEach(([k, r, a]) => var_(k) && oI.push({ z: z[k], c: r, ad: a }));
        if (f.kvl) oV.push({ z: z.Va, c: 'r', ad: ga }, { z: z.V1, b: z.Va, c: 'c', ad: 'V_1' }, { z: q.Vs, c: 'v', ad: 'V_s' });
        else {
          oV.push({ z: q.Vs, c: 'v', ad: 'V_s' });
          if (var_('V1')) oV.push({ z: z.Va, c: 'r', ad: ga }, { z: z.V1, c: 'c', ad: 'V_1' });
        }
        const orta = (a, b) => [(2 * a[0] + b[0]) / 3, (2 * a[1] + b[1]) / 3];
        const sat = [['Zs', 'Z_s', 'Ω'], ['Zp', 'Z_p', 'Ω'], ['Zq', 'Z_eq', 'Ω'], ['I1', 'I_1', 'A'], ['Va', 'V_g', 'V'], ['V1', 'V_1', 'V'], ['I2', 'I_2', 'A'], ['I3', 'I_3', 'A'], ['Vc', dik(q.c) + ' Ω', 'V'], ['Vd', dik(q.d) + ' Ω', 'V']]
          .map(([k, a, b]) => `<tr class="${yeni(k) ? 'simdi' : ''}"><th scope="row">${D.html(a)}</th><td>${var_(k) ? dik(z[k]) : ''}</td><td>${var_(k) ? fz(z[k], b) : '?'}</td></tr>`)
          .join('');
        PL.stage.innerHTML =
          `<div class="k15-spg"><div>${agCiz(q, z, f)}<div class="k15-duz"><div><p>Gerilimler</p>${duzlem({ w: 210, h: 190, x0: 72, y0: 118, k: 4.1, oklar: oV, dis: f.kvl && orta(z.Va, z.V1), etk: 'Gerilim fazörleri' })}</div><div><p>Akımlar</p>${duzlem({ w: 210, h: 190, x0: 60, y0: 110, k: 29, oklar: oI, dis: f.kcl && orta(z.I2, z.I3), etk: 'Akım fazörleri' })}</div></div></div>` +
          `<table class="k1-tb k15-tb"><thead><tr><th scope="col">Bulunan</th><th scope="col">a + jb</th><th scope="col">A∠θ</th></tr></thead><tbody>${sat}</tbody></table></div>`;
      },
    });
    O.card.classList.add('k1', 'k15');
    O.msg.setAttribute('aria-live', 'polite');
    O.delay = function () {
      return 5500 / [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5, 8][this.speed];
    };
    const eski = O.setView;
    O.setView = (k) => {
      eski(k);
      q = AG[k];
      O.load(agKare(q));
    };
    O.load(agKare(q));
  };

  // ---------------------------------------------------------------- 3) üç yöntem
  V.reg.ucYontem = function (host) {
    const c = D.kart(host, 'Aynı devrenin üç yöntemle çözümü', 'k15');
    const s = { yer: 1, kut: 1, akim: 1, E: 6, I: 2 };
    let son = '';
    const ust = el('div', 'k15-iki');
    const dv = el('div', 'viz-stage k1-sahne');
    const dz = el('div', 'viz-stage k1-sahne');
    ust.append(dv, dz);
    const r = el('div', 'viz-row k1-sat');
    const kay = el('div', 'k1-kaylar');
    const acik = D.canli();
    const uy = el('div', 'k15-uc');
    c.append(ust, r, kay, acik, uy);
    const cevir = (k, ad) => () => {
      s[k] *= -1;
      son = ad;
      ciz();
    };
    D.dugme(r, 'L ile C yer değiştir', cevir('yer', 'yer'), 'primary-soft');
    D.dugme(r, 'Gerilim kaynağını ters çevir', cevir('kut', 'kut'), 'primary-soft');
    D.dugme(r, 'Akım okunu ters çevir', cevir('akim', 'akim'), 'primary-soft');
    const kE = D.kaydir(kay, 'Gerilim kaynağı', { min: 0, max: 12, val: 6, yaz: (v) => v + ' V' }, (v) => {
      s.E = v;
      son = 'E';
      ciz();
    });
    const kI = D.kaydir(kay, 'Akım kaynağı', { min: 0, max: 8, val: 2, yaz: (v) => v + ' A' }, (v) => {
      s.I = v;
      son = 'I';
      ciz();
    });
    const ayar = (o) => {
      Object.assign(s, o);
      kE.set(s.E);
      kI.set(s.I);
      son = '';
      ciz();
    };
    D.dugme(r, 'Soru 15.3', () => ayar({ yer: 1, kut: 1, akim: 1, E: 6, I: 2 }));
    D.dugme(r, 'İkiz 15.3', () => ayar({ yer: -1, kut: -1, akim: 1, E: 8, I: 6 }));
    function ciz() {
      const E = s.kut * s.E;
      const Is = s.akim * s.I;
      const q = uc(s.yer, E, Is);
      const Io = q.dugum;
      // devre
      const sol = s.yer > 0 ? 'L' : 'C';
      const sg = s.yer > 0 ? 'C' : 'L';
      const zt = { L: 'j1 Ω', C: '−j1 Ω' };
      let o = D.tel([[40, 50], [420, 50], [420, 190], [40, 190], [40, 50]]) + D.tel([[160, 50], [160, 190]]) + D.tel([[290, 50], [290, 190]]);
      o += [160, 290].map((x) => D.dugum(x, 50) + D.dugum(x, 190)).join('');
      o += D.direnc(40, 120, { dik: true }) + D.yazi(60, 120, '1 Ω', 'dv-k', 'start') + elm(sol, 98, 50) + D.yazi(98, 22, zt[sol], 'dv-k');
      o += D.kaynak(160, 120, 'I', s.akim > 0 ? 'yukari' : 'asagi', { cls: 'dolu' }) + D.yazi(186, 120, s.I + ' A', 'dv-k', 'start');
      o += D.kaynak(225, 50, 'V', s.kut > 0 ? 'sag' : 'sol', { cls: 'dolu' }) + D.yazi(225, 18, s.E + ' V', 'dv-k');
      o += D.direnc(290, 112, { dik: true }) + D.yazi(272, 112, '1 Ω', 'dv-k', 'end') + D.ok(290, 164, 'asagi', 'io') + D.yazi(304, 164, 'I_o', 'kal d-v', 'start');
      o += D.direnc(356, 50) + D.yazi(356, 22, '1 Ω', 'dv-k') + elm(sg, 420, 120, true) + D.yazi(400, 120, zt[sg], 'dv-k', 'end');
      o += D.yazi(150, 32, 'V_1', 'dv-ad') + D.yazi(300, 32, 'V_2', 'dv-ad');
      dv.innerHTML = D.svg(446, 206, o, `Sol kol ${dik(q.Za)} ohm, sağ kol ${dik(q.Zb)} ohm, gerilim kaynağı ${s.E} V, artı ucu ${s.kut > 0 ? 'sağda' : 'solda'}, akım kaynağı ${s.I} A ${s.akim > 0 ? 'yukarı' : 'aşağı'}`);
      const mx = Math.max(1, Math.abs(q.s1[0]), boy(q.s2), boy(Io), boy(top(q.s1, q.s2)));
      const k = 88 / mx;
      dz.innerHTML = duzlem({
        w: 300, h: 206, x0: 150, y0: 103, k,
        oklar: [{ z: q.s1, c: 'c', ad: "I_o′", yan: boy(q.s1) * k > 24 ? (Io[1] > 0 ? 13 : -13) * (q.s1[0] < 0 ? -1 : 1) : 0 }, { z: q.s2, b: q.s1, c: 'l', ad: "I_o″", yan: (Io[1] > 0 ? 1 : -1) * (q.s2[0] < 0 ? -14 : 14) }, { z: Io, c: 'v', ad: boy(Io) > 1e-9 ? 'I_o' : '' }],
        etk: `Süperpozisyon katkıları ve toplamı: ${dik(Io)} amper`,
      });
      const isE = E ? (E > 0 ? ` − ${s.E}` : ` + ${s.E}`) : '';
      const par = (x) => (kes(x[0]) && kes(x[1]) ? `(${dik(x)})` : dik(x));
      const kart = (ad, st) => `<section><h4>${ad}</h4>${st.map((t) => `<p>${D.html(t)}</p>`).join('')}<p class="son">${D.html('I_o')} = <b>${dik(Io)} A</b></p></section>`;
      uy.innerHTML =
        kart('Düğüm', [`V_1 = V_2${isE}`, `V_1/(${dik(q.Za)})${Is < 0 ? ' + ' : ' − '}${s.I} + V_2 + V_2/(${dik(q.Zb)}) = 0`, `2·V_2 = ${dik(q.sag)}`]) +
        kart('Çevre', [`I_1 = ${say(-Is)} A`, `2·I_2 + (${dik(q.Zb)})·I_3 = ${dik(q.b1)}`, `(${dik(q.Zb)})·I_2 + (${dik(top([1, 0], q.Zb))})·I_3 = 0`, `Δ = 4, I_3 = ${dik(q.I3)}, I_o = −I_3`]) +
        kart('Süperpozisyon', [`yalnız ${s.I} A: I_o′ = ${say(Is)}/2 = ${dik(q.s1)}`, `yalnız ${s.E} V: I_o″ = ${say(E)}·(${dik(q.Zb)})/4 = ${dik(q.s2)}`, `${par(q.s1)} + ${par(q.s2)}`]);
      const m = {
        yer: `Sol kol ${dik(q.Za)}, sağ kol ${dik(q.Zb)} oldu. 1/(1+j) + 1/(1−j) yine 1, bu yüzden 2·V<sub>2</sub> değişmedi. Değişen, gerilim kaynağının bölündüğü payda. Kaynaklar gerçek sayı olduğu için I<sub>o</sub>'nun yalnız <b>sanal kısmının işareti</b> döndü.`,
        kut: `Kısıt şimdi V<sub>1</sub> = V<sub>2</sub>${isE}. Yalnız gerilim kaynağının katkısı (I<sub>o</sub>″) ters döndü. Akım kaynağının katkısı yerinde duruyor. Bu yüzden I<sub>o</sub> basitçe işaret <b>değiştirmedi</b>, bambaşka bir sayı oldu.`,
        akim: 'KCL\'de akım kaynağının işareti ve çevrede I<sub>1</sub> değişti. Yalnız I<sub>o</sub>′ ters döndü, I<sub>o</sub>″ aynı.',
        E: 'Gerilim kaynağı yalnız I<sub>o</sub>″ okunu uzatıp kısaltır, yönünü değiştirmez. I<sub>o</sub>′ hiç etkilenmez. Süperpozisyonun anlamı budur.',
        I: 'Akım kaynağı yalnız I<sub>o</sub>′ okunu değiştirir. Üç kol bu akımı paylaşır, yarısı orta dirençten geçer.',
      }[son] || 'Üç kutu aynı devreyi üç ayrı dille anlatıyor. Ara sayılar farklı, son satır hep aynı. Bir düğmeye bas ve hangi satırların değiştiğine bak.';
      acik.innerHTML = `<p class="k15-huk"><b>I<sub>o</sub> = ${dik(Io)} A</b> <span>= ${fz(Io)} A</span></p><p>${m}</p>` + (Io[0] < -1e-9 ? not('Gerçek kısım eksi. tan⁻¹ tuşu tek başına yanlış yarıyı gösterir, 180° düzeltmesi gerekir.') : '');
    }
    ciz();
  };

  // ---------------------------------------------------------------- 4) şık avı
  V.reg.acSik = function (host) {
    const c = D.kart(host, 'Çoktan seçmeli alıştırma: yanlış şık hangi hatadan geliyor?', 'k15');
    const bas = el('div', 'k1-bas');
    const puan = el('span', 'k1-puan');
    puan.setAttribute('aria-live', 'polite');
    bas.append(el('b', '', 'Şık avı'), puan);
    const soru = el('div', 'k15-soru');
    const sk = el('div', 'k15-sik');
    const acik = D.canli();
    const r = el('div', 'viz-row k1-sat');
    c.append(bas, soru, sk, acik, r);
    let n = 0;
    let d = 0;
    let q;
    const yeniB = D.dugme(r, 'Yeni soru', () => yeni(), 'primary');
    const metin = {
      seri: () => `Seri devrede R = ${q.R} Ω, Z_L = j${q.XL} Ω, Z_C = −j${-q.XC} Ω ve V = ${q.Vm}∠${say(q.tv)}° V. Akım I kaç amperdir?`,
      bolge: () => `Bir akım I = ${dik(q.z)} A bulundu. Kutupsal yazılışı hangisidir?`,
      kcl: () => `Düğüme I_1 = ${q.A[0]}∠${q.A[1]}° A giriyor. Çıkan kollardan birinde I_2 = ${q.B[0]}∠${say(q.B[1])}° A var. Öbür kolun akımı I_3 kaç amperdir?`,
    };
    const cozum = {
      seri: () => `Z = ${q.R} + j${q.XL} − j${-q.XC} = ${dik(q.Z)} = ${fz(q.Z)} Ω. I = ${q.Vm}/${say(boy(q.Z))} ∠ (${say(q.tv)}° − (${say(aci(q.Z))}°)).`,
      bolge: () => `Büyüklük √(${say(Math.abs(q.z[0]))}² + ${say(Math.abs(q.z[1]))}²) = ${say(boy(q.z))}. Tuş ${say(Math.atan(q.z[1] / q.z[0]) / RD)}° der. Gerçek kısım eksi: ${q.z[1] > 0 ? '+180°' : '−180°'} ekle, ${say(aci(q.z))}° olur.`,
      kcl: () => {
        const [a, b] = [P(...q.A), P(...q.B)];
        const z = top(a, eks(b));
        return `I_3 = I_1 − I_2 = (${dik(a)}) − (${dik(b)}) = ${dik(z)} A. ${z[0] < 0 ? 'Gerçek kısım eksi, açı düzeltmesi gerekir.' : 'Gerçek kısım artı, düzeltme gerekmez.'}`;
      },
    };
    const yaz = () => (puan.textContent = n ? `${n} soruda ${d} doğru` : 'Bir şık seç');
    function yeni() {
      q = sikUret(Math.random);
      soru.innerHTML = D.html(metin[q.tur]());
      sk.innerHTML = '';
      acik.innerHTML = '<p>Önce kâğıtta çöz. Sonra büyüklüğe ve açıya ayrı ayrı bak.</p>';
      q.sik.forEach((x, k) => {
        const b = D.dugme(sk, `${'ABCD'[k]})  ${x.y} A`, () => sec(k));
        b.dataset.k = k;
      });
      yeniB.textContent = 'Başka soru';
      yaz();
    }
    function sec(k) {
      const x = q.sik[k];
      n++;
      if (x.d) d++;
      sk.querySelectorAll('button').forEach((b, i) => {
        b.disabled = true;
        if (q.sik[i].d) b.classList.add('dgr');
        else if (i === k) b.classList.add('yns');
      });
      const t = (y) => y.replace(/([IV])_(\w)/g, '<i class="dv-i">$1</i><sub>$2</sub>');
      acik.innerHTML =
        `<p class="k1-hukum ${x.d ? 'ak' : 'pa'}">${x.d ? 'Doğru' : 'Yanlış'}</p>` +
        (x.d ? '' : `<p>${t(x.n)}</p>`) +
        satir(D.html(cozum[q.tur]())) +
        `<details><summary>Öbür şıklar nereden geliyor?</summary><ul>${q.sik.map((y, i) => (y.d || i === k ? '' : `<li><b>${'ABCD'[i]}</b> ${t(y.n)}</li>`)).join('')}</ul></details>`;
      yaz();
      yeniB.focus({ preventScroll: true });
    }
    yeni();
  };
})();
